/**
 * Background flair: soft green glows and two sweeping curves with a gold
 * glint, top-left and bottom-right, like the icon artwork. Purely
 * decorative and fixed behind the app.
 */
export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <svg className="backdrop-swoosh backdrop-swoosh--top" viewBox="0 0 600 400" preserveAspectRatio="none">
        <path className="swoosh-fill" d="M0 400C60 250 220 120 600 0H0Z" />
        <path className="swoosh-line" d="M0 330C90 210 250 110 520 30" />
        <path className="swoosh-gold" d="M150 190C250 120 360 70 470 45" />
      </svg>
      <svg className="backdrop-swoosh backdrop-swoosh--bottom" viewBox="0 0 600 400" preserveAspectRatio="none">
        <path className="swoosh-fill" d="M600 0C540 150 380 280 0 400H600Z" />
        <path className="swoosh-line" d="M600 70C510 190 350 290 80 370" />
        <path className="swoosh-gold" d="M450 210C350 280 240 330 130 355" />
      </svg>
    </div>
  );
}
