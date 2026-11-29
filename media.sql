-- ## media de leads por corretor, por plantao e periodo (ofertas aceitas 09/11)
select s.name, ((o.offered_at at time zone 'America/Sao_Paulo')::time < '13:30') manha, count(distinct o.lead_id) leads, count(distinct o.broker_id) corretores, round(count(distinct o.lead_id)::numeric / nullif(count(distinct o.broker_id),0), 1) media
from lead_offers o join unit_duty_schedules s on s.id=o.duty_schedule_id
where o.tenant_id='d47a4d41-4e45-450d-a0b8-a9e1be286903' and o.offered_at >= '2026-11-09T03:00Z' and o.offered_at < '2026-11-10T03:00Z' and o.accepted_at is not null
group by 1,2 order by 1,2 desc
-- ## media por plantao no dia todo
select s.name, count(distinct o.lead_id) leads, count(distinct o.broker_id) corretores, round(count(distinct o.lead_id)::numeric / nullif(count(distinct o.broker_id),0), 1) media
from lead_offers o join unit_duty_schedules s on s.id=o.duty_schedule_id
where o.tenant_id='d47a4d41-4e45-450d-a0b8-a9e1be286903' and o.offered_at >= '2026-11-09T03:00Z' and o.offered_at < '2026-11-10T03:00Z' and o.accepted_at is not null
group by 1 order by 1
