export function buildContentSecurityPolicy(isProd = process.env.NODE_ENV === 'production') {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(isProd ? [] : ["'unsafe-eval'"]),
    'https://www.google.com',
    'https://www.gstatic.com',
    'https://www.recaptcha.net',
    'https://apis.google.com',
    'https://va.vercel-scripts.com',
  ].join(' ');

  const connectSrc = [
    "'self'",
    ...(isProd ? [] : ['ws:', 'wss:']),
    'https://*.r2.cloudflarestorage.com',
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    'https://www.googleapis.com',
    'https://www.google.com',
    'https://www.gstatic.com',
    'https://www.recaptcha.net',
    'https://vitals.vercel-insights.com',
    'https://va.vercel-scripts.com',
  ].join(' ');

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.r2.cloudflarestorage.com https://www.gstatic.com https://www.google.com",
    `connect-src ${connectSrc}`,
    "frame-src 'self' https://www.google.com https://www.recaptcha.net https://*.firebaseapp.com",
  ].join('; ');
}

export function buildSecurityHeaders(isProd = process.env.NODE_ENV === 'production') {
  const headers = [
    {
      key: 'Content-Security-Policy',
      value: buildContentSecurityPolicy(isProd),
    },
    {
      key: 'X-Frame-Options',
      value: 'DENY',
    },
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=()',
    },
    {
      key: 'Cross-Origin-Opener-Policy',
      value: 'same-origin-allow-popups',
    },
  ];

  if (isProd) {
    headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=63072000; includeSubDomains',
    });
  }

  return headers;
}
