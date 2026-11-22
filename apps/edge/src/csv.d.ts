// CSV files are bundled as text by the wrangler "Text" rule (see wrangler.toml).
declare module "*.csv" {
  const text: string;
  export default text;
}
