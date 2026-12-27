/** Languages Pulse has a chart for. Keep in step with CHART_LANGUAGES in trending-charts.ts. */
export const LANGUAGES = [
  { id: "hindi", label: "Hindi" },
  { id: "punjabi", label: "Punjabi" },
  { id: "english", label: "English" },
  { id: "tamil", label: "Tamil" },
  { id: "telugu", label: "Telugu" },
  { id: "malayalam", label: "Malayalam" },
  { id: "kannada", label: "Kannada" },
  { id: "marathi", label: "Marathi" },
  { id: "bengali", label: "Bengali" },
  { id: "gujarati", label: "Gujarati" },
  { id: "bhojpuri", label: "Bhojpuri" },
] as const;

export const languageLabel = (id: string) => LANGUAGES.find((l) => l.id === id)?.label ?? id;
