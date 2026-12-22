import type { MetadataRoute } from 'next';

// Web app manifest — makes wacrm installable as a standalone app
// (Android Chrome "Instalar app", iOS Safari "Agregar a pantalla de
// inicio"). Required for push notifications on iOS (16.4+ only
// delivers Web Push to home-screen apps).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'wacrm',
    short_name: 'wacrm',
    description: 'CRM de WhatsApp',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#020617',
    theme_color: '#020617',
    icons: [
      { src: '/icons/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
