type Values = { daily_impressions: number | null; daily_interactions: number | null };
export function facebookDaily(form: FormData) {
  return {
    daily_impressions: Number(form.get("daily_impressions")),
    daily_interactions: Number(form.get("daily_interactions")),
  };
}
export default function FacebookDailyFields({ values }: { values?: Values }) {
  return <>{([["daily_impressions", "Tayangan harian"], ["daily_interactions", "Interaksi harian"]] as const).map(([name,label]) =>
    <label key={name} className="label">{label}<input type="number" className="input mt-1" min="0" step="1" required name={name} defaultValue={values?.[name] ?? ""} placeholder="0" /></label>
  )}</>;
}
