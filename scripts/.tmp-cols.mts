import postgres from "postgres";
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const want = ["id","tenant_id","branch_id","queue_id","name","type_id","day_of_week","starts_at","ends_at","priority","minimum_brokers","maximum_brokers","max_leads_per_broker","shift_split_at","attendance_mode","status","timezone","valid_from","valid_until","webhook_credential_id","created_by","created_at","updated_at"];
const cols = await sql`select column_name from information_schema.columns where table_name = 'unit_duty_schedules'`;
const have = new Set(cols.map((r) => r.column_name));
console.log("faltando:", want.filter((c) => !have.has(c)));
try { await sql`select ${sql(want)} from unit_duty_schedules limit 1`; console.log("select ok"); } catch (e) { console.log("erro:", (e as Error).message); }
await sql.end();
