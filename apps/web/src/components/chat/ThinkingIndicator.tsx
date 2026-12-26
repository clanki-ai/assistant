const THINKING_TEXT = "Thinking";
const WAVE_STAGGER_S = 0.12;

export function ThinkingIndicator() {
  return (
    <p role="status" aria-live="polite" className="m-0 text-xs">
      <span className="thinking-indicator" aria-hidden>
        {THINKING_TEXT.split("").map((char, index) => (
          <span
            // oxlint-disable-next-line react/no-array-index-key -- the letters never change
            key={index}
            className="thinking-indicator-char"
            style={{ animationDelay: `${index * WAVE_STAGGER_S}s` }}
          >
            {char}
          </span>
        ))}
        <span
          className="thinking-indicator-char thinking-indicator-dots"
          style={{ animationDelay: `${THINKING_TEXT.length * WAVE_STAGGER_S}s` }}
        />
      </span>
      <span className="sr-only">Thinking</span>
    </p>
  );
}
