/* eslint-disable @next/next/no-img-element -- tiny static SVG, no optimisation needed */
export function Brand() {
  return (
    <span className="brand">
      <img className="brand-mark" src="/icon.svg" alt="" width={34} height={34} />
      <span className="brand-name">
        Budg<span className="brand-it">IT</span>
      </span>
    </span>
  );
}
