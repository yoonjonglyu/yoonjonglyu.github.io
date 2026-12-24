'use client';

export default function GlobalError() {
  return (
    <html lang="en" style={{backgroundColor: '#0b0e14', color: '#fff'}}>
      <body style={{fontFamily: 'system-ui', padding: '24px'}}>
        <h1>ISA Archive couldn’t load</h1>
        <p>Reconnect or reload to get the latest version.</p>
        <button onClick={() => window.location.reload()}>Reload</button>
      </body>
    </html>
  );
}
