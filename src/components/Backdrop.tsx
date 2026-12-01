/**
 * Background flair: soft green glows and two sweeping curves with a gold
 * glint, top-left and bottom-right, like the icon artwork. Everything is
 * blurred so it reads as light, not lines. Decorative, fixed behind the app.
 */
function Swoosh({ corner }: { corner: "top" | "bottom" }) {
  const id = `swoosh-${corner}`;
  const top = corner === "top";
  return (
    <svg
      className={`backdrop-swoosh backdrop-swoosh--${corner}`}
      viewBox="0 0 600 400"
      preserveAspectRatio="none"
    >
      <defs>
        <filter id={`${id}-wide`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="22" />
        </filter>
        <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      <path
        className="swoosh-fill"
        filter={`url(#${id}-wide)`}
        d={top ? "M-40 440C60 250 220 120 640 -40H-40Z" : "M640 -40C540 150 380 280 -40 440H640Z"}
      />
      <path
        className="swoosh-line"
        filter={`url(#${id}-soft)`}
        d={top ? "M0 330C90 210 250 110 520 30" : "M600 70C510 190 350 290 80 370"}
      />
      <path
        className="swoosh-gold"
        filter={`url(#${id}-soft)`}
        d={top ? "M150 190C250 120 360 70 470 45" : "M450 210C350 280 240 330 130 355"}
      />
    </svg>
  );
}

export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <Swoosh corner="top" />
      <Swoosh corner="bottom" />
    </div>
  );
}
