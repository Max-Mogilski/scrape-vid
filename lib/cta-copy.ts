export const CTA_COPY = [
  "did you learn spanish today bro?",
  "still scrolling?",
  "your latina wife is waiting",
  "learn 1 spanish word first",
  "earn your screen time",
  "unlock scrolling with spanish",
  "bro, one word first",
  "you said you wanted to learn spanish",
  "stop scrolling for free",
  "learn spanish, then scroll",
]

export function getRandomCTA(): string {
  return CTA_COPY[Math.floor(Math.random() * CTA_COPY.length)]
}

export function getShuffledCTAs(): string[] {
  return [...CTA_COPY].sort(() => Math.random() - 0.5)
}
