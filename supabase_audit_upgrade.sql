-- Production Scale, Concurrency & Slot-Locking Audit Upgrade

-- 1. Prevent double-booking the exact same active time slot at DB level
-- First clean any accidental duplicate slots in demo data if any exist
with ranked as (
  select id, row_number() over (partition by chamber_id, appointment_date, appointment_time order by created_at asc) as rn
  from public.appointments
  where status <> 'cancelled'
)
update public.appointments a
set appointment_time = to_char((a.appointment_time::time + ((r.rn - 1) * interval '30 minutes')), 'HH24:MI')
from ranked r
where a.id = r.id and r.rn > 1;

create unique index if not exists uq_appointments_active_slot
  on public.appointments (chamber_id, appointment_date, appointment_time)
  where status <> 'cancelled';

-- 2. Public RPC: Get already booked time slots for a specific date & chamber
create or replace function public.get_booked_slots(p_date date, p_chamber_id text default 'islam-dental')
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(appointment_time order by appointment_time), '[]'::jsonb)
  from public.appointments
  where appointment_date = coalesce(p_date, current_date)
    and chamber_id = coalesce(p_chamber_id, 'islam-dental')
    and status <> 'cancelled';
$$;
grant execute on function public.get_booked_slots(date, text) to anon, authenticated;

-- 3. Hardened book_appointment: Advisory transaction lock + Double-book guard + Anti-spam per-phone cap
create or replace function public.book_appointment(
  p_name text,
  p_phone text,
  p_age int,
  p_chamber_id text,
  p_service_name text,
  p_date date,
  p_time text,
  p_fee numeric default 500,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_serial int;
  v_id uuid;
  v_clean_phone text;
  v_chamber text := coalesce(p_chamber_id, 'islam-dental');
  v_time text := coalesce(p_time, '17:30');
  v_existing_count int;
begin
  v_clean_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  if length(trim(coalesce(p_name, ''))) < 2 or length(v_clean_phone) < 10 then
    raise exception 'অনুগ্রহ করে সঠিক নাম এবং মোবাইল নম্বর দিন।';
  end if;

  if p_date < current_date - 1 then
    raise exception 'অতীতের তারিখে অ্যাপয়েন্টমেন্ট বুক করা যাবে না।';
  end if;

  -- Transaction-scoped advisory lock prevents serial_no & slot race conditions under 1000+ concurrent users
  perform pg_advisory_xact_lock(hashtext(v_chamber || ':' || p_date::text));

  -- Check if time slot is already booked by someone else
  if exists (
    select 1 from public.appointments
    where chamber_id = v_chamber
      and appointment_date = p_date
      and appointment_time = v_time
      and status <> 'cancelled'
  ) then
    raise exception 'SLOT_TAKEN: দুঃখিত, এই সময়টি ইতিমধ্যে অন্য একজন বুক করে ফেলেছেন! অনুগ্রহ করে অন্য একটি ফাঁকা সময় বেছে নিন।';
  end if;

  -- Anti-spam guard: Max 2 active bookings per phone number on the same day
  select count(*) into v_existing_count
  from public.appointments
  where appointment_date = p_date
    and status <> 'cancelled'
    and right(regexp_replace(patient_phone, '\D', '', 'g'), 10) = right(regexp_replace(v_clean_phone, '\D', '', 'g'), 10);

  if v_existing_count >= 2 then
    raise exception 'এই মোবাইল নম্বর দিয়ে এই তারিখে ইতিমধ্যে সর্বোচ্চ সংখ্যক বুকিং করা আছে।';
  end if;

  select coalesce(max(serial_no), 0) + 1 into v_serial
  from public.appointments
  where appointment_date = p_date and chamber_id = v_chamber;

  insert into public.appointments (
    serial_no, patient_name, patient_phone, patient_age,
    chamber_id, service_name, appointment_date, appointment_time,
    total_fee, notes
  )
  values (
    v_serial, trim(p_name), v_clean_phone, p_age,
    v_chamber, coalesce(p_service_name, 'কনসালটেশন'),
    p_date, v_time,
    coalesce(p_fee, 500), coalesce(p_notes, '')
  )
  returning id into v_id;

  update public.clinic_state set updated_at = now() where id = 1;

  return jsonb_build_object(
    'id', v_id,
    'serial_no', v_serial,
    'patient_name', trim(p_name),
    'chamber_id', v_chamber,
    'appointment_date', p_date,
    'appointment_time', v_time
  );
end;
$$;
grant execute on function public.book_appointment(text, text, int, text, text, date, text, numeric, text) to anon, authenticated;

-- 4. Upgrade admin_get_all with bounded scalable limits + fast Postgres date-wise summary
create or replace function public.admin_get_all(p_pass text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sec record;
begin
  if not private.check_admin(p_pass) then
    raise exception 'Unauthorized';
  end if;

  select twilio_sid, twilio_from, webhook_base, (length(coalesce(twilio_token, '')) > 4) as has_token
  into v_sec from private.secrets where id = 1;

  return jsonb_build_object(
    'appointments', coalesce((select jsonb_agg(row_to_json(a)) from (select * from public.appointments order by appointment_date desc, serial_no asc limit 500) a), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(row_to_json(t)) from (select * from public.transactions order by tx_date desc, created_at desc limit 500) t), '[]'::jsonb),
    'date_summary', coalesce((
      select jsonb_agg(row_to_json(ds)) from (
        select
          appointment_date,
          count(*) filter (where status <> 'cancelled') as total_count,
          count(*) filter (where call_status = 'confirmed_press_1' or status = 'confirmed') as confirmed_count,
          count(*) filter (where status = 'completed') as completed_count,
          coalesce(sum(paid_amount) filter (where status <> 'cancelled'), 0) as total_paid,
          coalesce(sum(greatest(0, total_fee - paid_amount)) filter (where status <> 'cancelled'), 0) as total_due
        from public.appointments
        group by appointment_date
        order by appointment_date desc
        limit 60
      ) ds
    ), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(row_to_json(s)) from (select * from public.services order by sort_order asc, title_en asc) s), '[]'::jsonb),
    'chambers', coalesce((select jsonb_agg(row_to_json(c)) from (select * from public.chambers order by is_primary desc) c), '[]'::jsonb),
    'clinic_state', (select row_to_json(cs) from public.clinic_state cs where id = 1),
    'twilio', jsonb_build_object('sid', coalesce(v_sec.twilio_sid, ''), 'from', coalesce(v_sec.twilio_from, ''), 'webhook_base', coalesce(v_sec.webhook_base, ''), 'configured', coalesce(v_sec.has_token, false))
  );
end;
$$;
grant execute on function public.admin_get_all(text) to anon, authenticated;
