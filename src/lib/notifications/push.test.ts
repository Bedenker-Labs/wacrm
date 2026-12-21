import { describe, expect, it } from 'vitest';
import {
  buildInboundPushPayload,
  parsePushSubscriptionInput,
  pushConversationUrl,
  urlBase64ToUint8Array,
} from './push';

const VALID = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123:def',
  keys: {
    p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  },
};

describe('parsePushSubscriptionInput', () => {
  it('accepts a well-formed subscription', () => {
    const result = parsePushSubscriptionInput(VALID);
    expect(result).toEqual({
      ok: true,
      value: {
        endpoint: VALID.endpoint,
        p256dh: VALID.keys.p256dh,
        auth: VALID.keys.auth,
      },
    });
  });

  it('rejects non-object bodies and missing keys', () => {
    expect(parsePushSubscriptionInput(null).ok).toBe(false);
    expect(parsePushSubscriptionInput('x').ok).toBe(false);
    expect(parsePushSubscriptionInput({ endpoint: VALID.endpoint }).ok).toBe(false);
    expect(
      parsePushSubscriptionInput({ endpoint: VALID.endpoint, keys: {} }).ok,
    ).toBe(false);
  });

  it('rejects non-https endpoints and oversized input', () => {
    expect(
      parsePushSubscriptionInput({ ...VALID, endpoint: 'http://example.com' }).ok,
    ).toBe(false);
    expect(
      parsePushSubscriptionInput({ ...VALID, endpoint: 'https://' + 'a'.repeat(3000) }).ok,
    ).toBe(false);
  });

  it('rejects malformed keys', () => {
    expect(
      parsePushSubscriptionInput({
        ...VALID,
        keys: { ...VALID.keys, p256dh: 'not valid base64url!' },
      }).ok,
    ).toBe(false);
    expect(
      parsePushSubscriptionInput({
        ...VALID,
        keys: { ...VALID.keys, auth: '' },
      }).ok,
    ).toBe(false);
  });
});

describe('buildInboundPushPayload', () => {
  it('uses the contact name as title and the text as body', () => {
    const payload = buildInboundPushPayload({
      conversationId: 'conv-1',
      contact: { name: 'Ada Lovelace', phone: '+595981000000' },
      contentType: 'text',
      contentText: 'Hola, quiero info',
    });
    expect(payload).toEqual({
      title: 'Ada Lovelace',
      body: 'Hola, quiero info',
      url: '/inbox?c=conv-1',
      tag: 'conv-1',
    });
  });

  it('falls back to phone / username / generic title', () => {
    expect(
      buildInboundPushPayload({
        conversationId: 'c2',
        contact: { name: null, wa_username: 'juan', phone: '+595' },
        contentType: 'text',
        contentText: 'hola',
      }).title,
    ).toBe('@juan');
    expect(
      buildInboundPushPayload({
        conversationId: 'c3',
        contact: null,
        contentType: 'text',
        contentText: 'hola',
      }).title,
    ).toBe('New message');
  });

  it('describes media messages with their caption', () => {
    const payload = buildInboundPushPayload({
      conversationId: 'c4',
      contact: { name: 'Zaca' },
      contentType: 'image',
      contentText: 'comprobante',
    });
    expect(payload.body).toBe('📷 Photo · comprobante');
  });

  it('encodes conversation ids in the deep link', () => {
    expect(pushConversationUrl('a/b')).toBe('/inbox?c=a%2Fb');
  });
});

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url without padding', () => {
    const bytes = urlBase64ToUint8Array('AQID');
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
  });
});
