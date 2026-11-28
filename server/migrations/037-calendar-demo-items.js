import catalog from "../src/calendar-demo-catalog.json" with { type: "json" };

export default async function migrate(client) {
  await client.query(`
    INSERT INTO calendar_demo_items (id, topic, title, description, due, path)
    SELECT id, topic, name, COALESCE(description, ''), due, path
    FROM jsonb_to_recordset($1::jsonb) AS entry(id text, topic text, name text, description text, due timestamptz, path text)
    ON CONFLICT (id) DO NOTHING
  `, [JSON.stringify(catalog)]);
}
