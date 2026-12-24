'use client';

export default function ErrorPage() {
  return (
    <section role="alert">
      <h1>This page couldn’t load</h1>
      <p>Reload to get the latest version of ISA Archive.</p>
      <button onClick={() => window.location.reload()}>Reload</button>
    </section>
  );
}
