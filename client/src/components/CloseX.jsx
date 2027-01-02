// The one close / remove cross used across the admin panel: a drawn icon (not the ✕ character), so it is the same size,
// weight and centre in every button. Plain SVG with no CSS import, so it is safe in shared components too.
export default function CloseX({ size = 16 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>;
}
// Left / right arrow in the same drawn style (photo order buttons).
export const Arrow = ({ dir = 'right', size = 14 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{dir === 'left' ? <path d="M19 12H5M11 6l-6 6 6 6" /> : <path d="M5 12h14M13 6l6 6-6 6" />}</svg>;
