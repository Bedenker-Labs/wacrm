import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { findExistingContact } from '@/lib/contacts/dedupe'

/**
 * Log an OUTBOUND WhatsApp message that was sent by an external worker
 * (the `recordame` reminder worker) directly through Meta's Graph API,
 * so it shows up in the wacrm conversation thread alongside the
 * customer's replies.
 *
 * Context: reminders are sent by the recordame worker, not by wacrm, so
 * wacrm never recorded them — the inbox showed only the customer's
 * answers, never what we sent. This endpoint lets the worker mirror each
 * send into wacrm as a `bot` message right after Meta accepts it.
 *
 * Auth: shared secret in the `x-internal-secret` header, matched against
 * `RECORDAME_WORKER_SECRET` (same pattern as the automations cron route).
 *
 * Idempotent: the message is upserted on the unique index
 * (conversation_id, message_id) — migration 037. Re-posting the same
 * wamid (a worker retry, or the retroactive backfill run twice) is a
 * no-op. When no wamid is available, pass `message_id: null` and the
 * caller is responsible for not double-posting (the backfill dedups on
 * its own before calling).
 *
 * This NEVER bumps unread_count: an outbound message we sent is not an
 * unread message from the customer. It only refreshes the conversation's
 * last-message summary.
 */
export async function POST(request: Request) {
  const expected = process.env.RECORDAME_WORKER_SECRET
  if (!expected) {
    return NextResponse.json(
      { error: 'outbound-log not configured' },
      { status: 503 },
    )
  }
  const supplied = request.headers.get('x-internal-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: {
    account_id?: string
    phone?: string
    name?: string | null
    text?: string
    message_id?: string | null
    template_name?: string | null
    sent_at?: string | null
  }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'invalid JSON' }, { status: 400 })
  }

  const accountId = (body.account_id || '').trim()
  const phone = (body.phone || '').trim()
  const text = (body.text || '').trim()
  if (!accountId || !phone || !text) {
    return NextResponse.json(
      { error: 'account_id, phone and text are required' },
      { status: 400 },
    )
  }

  const admin = supabaseAdmin()

  // The account's owner user, used as the NOT NULL audit user_id on new
  // contact / conversation rows (same choice the webhook makes).
  const { data: account, error: accErr } = await admin
    .from('accounts')
    .select('owner_user_id')
    .eq('id', accountId)
    .maybeSingle()
  if (accErr || !account) {
    return NextResponse.json({ error: 'account not found' }, { status: 404 })
  }
  const ownerUserId = account.owner_user_id as string

  // 1) Find or create the contact by phone.
  let contact = await findExistingContact(admin, accountId, phone)
  if (!contact) {
    const { data: newContact, error: cErr } = await admin
      .from('contacts')
      .insert({
        account_id: accountId,
        user_id: ownerUserId,
        phone,
        name: body.name || null,
      })
      .select()
      .single()
    if (cErr || !newContact) {
      // A racing insert may have just created it — try the lookup once more.
      contact = await findExistingContact(admin, accountId, phone)
      if (!contact) {
        return NextResponse.json(
          { error: `contact upsert failed: ${cErr?.message ?? 'unknown'}` },
          { status: 500 },
        )
      }
    } else {
      contact = newContact
    }
  } else if (body.name && !contact.name) {
    // Backfill a name we didn't have before (reminders carry the debtor's
    // full name; the inbound-only contact row often had none).
    await admin
      .from('contacts')
      .update({ name: body.name, updated_at: new Date().toISOString() })
      .eq('id', contact.id)
  }

  // Every branch above either assigned a non-null contact or returned early,
  // but TS can't narrow across the reassignments (the Supabase insert is
  // untyped). This guard makes the non-null guarantee explicit for the
  // compiler and is a cheap backstop if a branch ever regresses.
  if (!contact) {
    return NextResponse.json(
      { error: 'contact resolution failed' },
      { status: 500 },
    )
  }
  const contactId = contact.id as string

  // 2) Find or create the conversation (one per account+contact), oldest-first.
  const { data: convRows, error: convFindErr } = await admin
    .from('conversations')
    .select('*')
    .eq('account_id', accountId)
    .eq('contact_id', contactId)
    .order('created_at', { ascending: true })
    .limit(1)
  if (convFindErr) {
    return NextResponse.json(
      { error: `conversation lookup failed: ${convFindErr.message}` },
      { status: 500 },
    )
  }
  let conversation = convRows && convRows.length > 0 ? convRows[0] : null
  if (!conversation) {
    const { data: newConv, error: ncErr } = await admin
      .from('conversations')
      .insert({
        account_id: accountId,
        user_id: ownerUserId,
        contact_id: contactId,
        status: 'open',
      })
      .select()
      .single()
    if (ncErr || !newConv) {
      // Lose the unique-index race → re-read the survivor.
      const { data: again } = await admin
        .from('conversations')
        .select('*')
        .eq('account_id', accountId)
        .eq('contact_id', contactId)
        .order('created_at', { ascending: true })
        .limit(1)
      conversation = again && again.length > 0 ? again[0] : null
      if (!conversation) {
        return NextResponse.json(
          { error: `conversation upsert failed: ${ncErr?.message ?? 'unknown'}` },
          { status: 500 },
        )
      }
    } else {
      conversation = newConv
    }
  }

  // Same narrowing caveat as the contact block above — make the non-null
  // guarantee explicit for the compiler.
  if (!conversation) {
    return NextResponse.json(
      { error: 'conversation resolution failed' },
      { status: 500 },
    )
  }
  const convId = conversation.id as string
  const prevLastAt = conversation.last_message_at as string | null

  // 3) Idempotent insert of the outbound message. The unique index on
  //    (conversation_id, message_id) makes a re-post a no-op; ignoreDuplicates
  //    turns the conflict into ON CONFLICT DO NOTHING, and .select() returns
  //    the row only on a genuine first insert. When message_id is null there
  //    is no conflict target, so the caller must dedup itself (the backfill does).
  const sentAt = body.sent_at || new Date().toISOString()
  const messageId = body.message_id ?? null
  const { data: inserted, error: msgErr } = await admin
    .from('messages')
    .upsert(
      {
        conversation_id: convId,
        sender_type: 'bot',
        content_type: 'template',
        content_text: text,
        template_name: body.template_name || null,
        message_id: messageId,
        status: 'sent',
        created_at: sentAt,
      },
      { onConflict: 'conversation_id,message_id', ignoreDuplicates: true },
    )
    .select()

  if (msgErr) {
    return NextResponse.json(
      { error: `message insert failed: ${msgErr.message}` },
      { status: 500 },
    )
  }

  const didInsert = Boolean(inserted && inserted.length > 0)

  // 4) Refresh the conversation's last-message summary — but only if this
  //    send is newer than what's already there, and NEVER touch unread_count
  //    (an outbound message is not an unread customer message). Skip entirely
  //    on an idempotent replay.
  if (didInsert) {
    if (!prevLastAt || new Date(sentAt) >= new Date(prevLastAt)) {
      await admin
        .from('conversations')
        .update({
          last_message_text: text,
          last_message_at: sentAt,
          updated_at: new Date().toISOString(),
        })
        .eq('id', convId)
    }
  }

  return NextResponse.json({
    ok: true,
    conversation_id: convId,
    contact_id: contactId,
    inserted: didInsert,
    deduped: !didInsert,
  })
}
