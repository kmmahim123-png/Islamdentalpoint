-- Islam Dental Point & Abedin Dental Care - Complete Supabase Schema
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create extension if not exists pgcrypto with schema extensions;

create table if not exists private.secrets (
  id int primary key default 1 check (id = 1),
  pass_hash text not null,
  twilio_sid text default '',
  twilio_token text default '',
  twilio_from text default '',
  webhook_base text default ''
);

insert into private.secrets (id, pass_hash)
values (1, extensions.crypt('CHANGE_ME_ADMIN_PASS', extensions.gen_salt('bf')))
on conflict (id) do nothing;

create or replace function private.check_admin(p_pass text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists(
    select 1 from private.secrets
    where id = 1 and pass_hash = extensions.crypt(coalesce(p_pass, ''), pass_hash)
  );
$$;
revoke all on function private.check_admin(text) from public, anon, authenticated;

-- 1. Chambers
create table if not exists public.chambers (
  id text primary key,
  name_bn text not null,
  name_en text not null,
  address_bn text not null,
  address_en text not null,
  schedule_bn text not null,
  schedule_en text not null,
  phone text not null,
  map_link text not null,
  map_query text not null,
  is_primary boolean default false
);

-- 2. Dental Services & Pricing
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  title_bn text not null,
  title_en text not null,
  category text not null default 'general',
  price_min int not null,
  price_max int,
  duration_mins int default 30,
  desc_bn text default '',
  desc_en text default '',
  sort_order int default 0
);

-- 3. Appointments & Patient Clinical/Financial Ledger
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  serial_no int not null,
  patient_name text not null,
  patient_phone text not null,
  patient_age int,
  chamber_id text references public.chambers(id) default 'islam-dental',
  service_name text not null,
  appointment_date date not null,
  appointment_time text not null default '17:30',
  status text not null default 'pending' check (status in ('pending','confirmed','reschedule_requested','completed','cancelled')),
  call_status text not null default 'not_called' check (call_status in ('not_called','calling','confirmed_press_1','declined_press_2','no_answer')),
  last_called_at timestamptz,
  call_log_note text default '',
  total_fee numeric not null default 0,
  paid_amount numeric not null default 0,
  next_visit_date date,
  next_visit_note text default '',
  notes text default '',
  tooth_chart jsonb not null default '{}'::jsonb,
  prescription jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_appointments_date_chamber on public.appointments(appointment_date, chamber_id);
create index if not exists idx_appointments_phone on public.appointments(patient_phone);
create index if not exists idx_appointments_next_visit on public.appointments(next_visit_date) where next_visit_date is not null;

-- 4. Income & Expense Ledger
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  tx_date date not null default current_date,
  tx_type text not null check (tx_type in ('income','expense')),
  category text not null,
  amount numeric not null check (amount >= 0),
  appointment_id uuid references public.appointments(id) on delete set null,
  patient_name text default '',
  note text default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_date_type on public.transactions(tx_date, tx_type);

-- 5. Live Clinic Queue & Auto-Call Settings
create table if not exists public.clinic_state (
  id int primary key default 1 check (id = 1),
  active_chamber_id text references public.chambers(id) default 'islam-dental',
  current_serial int not null default 1,
  queue_status text not null default 'open' check (queue_status in ('open','break','closed')),
  notice_bn text default 'রবিবার ও বুধবার আবেদীন ডেন্টাল কেয়ার এবং অন্যান্য দিন ইসলাম ডেন্টাল পয়েন্টে নিয়মিত রোগী দেখা হয়।',
  notice_en text default 'Regular consultations at Islam Dental Point & Abedin Dental Care (Sun & Wed, 5 PM - 10 PM).',
  auto_call_enabled boolean not null default true,
  call_lead_minutes int not null default 120,
  ivr_script_bn text not null default 'আসসালামু আলাইকুম। ডাঃ মোঃ মফিজুল ইসলাম রাসেলের ডেন্টাল চেম্বার থেকে বলছি। আজ আপনার একটি অ্যাপয়েন্টমেন্ট রয়েছে। আপনি যদি আজ নির্দিষ্ট সময়ে চেম্বারে আসতে পারেন, তবে ফোনের কিপ্যাডে ১ চাপুন। আর আজ না আসতে পারলে বা তারিখ পরিবর্তন করতে চাইলে ২ চাপুন। ধন্যবাদ।',
  updated_at timestamptz not null default now()
);

-- Enable RLS on all public tables
alter table public.chambers enable row level security;
alter table public.services enable row level security;
alter table public.appointments enable row level security;
alter table public.transactions enable row level security;
alter table public.clinic_state enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.chambers, public.services, public.clinic_state to anon, authenticated;

drop policy if exists "public_read_chambers" on public.chambers;
create policy "public_read_chambers" on public.chambers for select to anon, authenticated using (true);

drop policy if exists "public_read_services" on public.services;
create policy "public_read_services" on public.services for select to anon, authenticated using (true);

drop policy if exists "public_read_clinic_state" on public.clinic_state;
create policy "public_read_clinic_state" on public.clinic_state for select to anon, authenticated using (true);

-- Realtime publication on clinic_state (safe heartbeat for live sync without exposing private patient rows)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'clinic_state'
  ) then
    alter publication supabase_realtime add table public.clinic_state;
  end if;
end $$;

-- Seed Chambers
insert into public.chambers (id, name_bn, name_en, address_bn, address_en, schedule_bn, schedule_en, phone, map_link, map_query, is_primary)
values
  (
    'islam-dental',
    'ইসলাম ডেন্টাল পয়েন্ট',
    'Islam Dental Point',
    '৭৬৮ দনিয়া - ধোলাইপাড় রোড, দনিয়া, ঢাকা',
    '768 Dhonia - Dholaipar Rd, Dania, Dhaka',
    'শনিবার, সোম, মঙ্গল, বৃহস্পতি ও শুক্রবার • বিকাল ৫:০০টা – রাত ১০:০০টা',
    'Sat, Mon, Tue, Thu & Fri • 5:00 PM – 10:00 PM',
    '+8801784676307',
    'https://maps.app.goo.gl/cHWpYoLixBeQ1SYP9',
    'Islam+Dental+Point,768+Dhonia+-+Dholaipar+Rd,Dhaka',
    true
  ),
  (
    'abedin-dental',
    'আবেদীন ডেন্টাল কেয়ার',
    'Abedin Dental Care',
    '১৩৯২ জামান টাওয়ার (২য় তলা), দনিয়া ক্লাবের পূর্বপাশে, দনিয়া, কদমতলী, ঢাকা-১২৩৬',
    '1392 Zaman Tower (2nd Floor), East side of Dania Club, Dania, Kadamtali, Dhaka-1236',
    'রবিবার ও বুধবার • বিকাল ৫:০০টা – রাত ১০:০০টা',
    'Sunday & Wednesday • 5:00 PM – 10:00 PM',
    '+8801784676307',
    'https://maps.app.goo.gl/cHWpYoLixBeQ1SYP9',
    'Zaman+Tower+Dania+Club+Kadamtali+Dhaka+1236',
    false
  )
on conflict (id) do update set
  name_bn = excluded.name_bn,
  name_en = excluded.name_en,
  address_bn = excluded.address_bn,
  address_en = excluded.address_en,
  schedule_bn = excluded.schedule_bn,
  schedule_en = excluded.schedule_en,
  phone = excluded.phone,
  map_link = excluded.map_link,
  map_query = excluded.map_query,
  is_primary = excluded.is_primary;

insert into public.clinic_state (id, active_chamber_id, current_serial, queue_status)
values (1, 'islam-dental', 2, 'open')
on conflict (id) do nothing;

-- Seed Services (only if empty)
insert into public.services (title_bn, title_en, category, price_min, price_max, duration_mins, desc_bn, desc_en, sort_order)
select * from (values
  ('কনসালটেশন ও ডিজিটাল ওরাল চেকআপ', 'Consultation & Digital Oral Exam', 'general', 500, 500, 20, 'বিসিএস ডেন্টাল সার্জন ও প্রস্থডোনটিক্স বিশেষজ্ঞের পূর্ণাঙ্গ চেকআপ ও চিকিৎসা পরিকল্পনা।', 'Comprehensive dental assessment & treatment planning by BCS Dental Surgeon.', 1),
  ('আল্ট্রাসনিক স্কেলিং ও পলিশিং', 'Ultrasonic Scaling & Polishing', 'general', 1500, 2500, 35, 'দাঁতের পাথর, দাগ ও মাড়ি দিয়ে রক্ত পড়া নিরাময়ে আধুনিক ব্যথামুক্ত স্কেলিং।', 'Gentle ultrasonic plaque/tartar removal and stain polishing for healthy gums.', 2),
  ('রুট ক্যানেল ট্রিটমেন্ট (RCT)', 'Root Canal Treatment (Rotary RCT)', 'endodontics', 4000, 7000, 45, 'আধুনিক রোটারি মেশিন ও অ্যাপেক্স লোকেটরের সাহায্যে দাঁত না তুলে ব্যথামুক্ত রুট ক্যানেল।', 'Modern rotary endodontics to save infected teeth painlessly.', 3),
  ('জিরকোনিয়া ও পোরসেলিন ক্যাপ / ক্রাউন', 'Zirconia & Porcelain Dental Crown', 'prosthodontics', 5000, 15000, 40, 'প্রস্থডোনটিক্স বিশেষজ্ঞের তত্ত্বাবধানে প্রাকৃতিক দাঁতের মতো মজবুত ও নিখুঁত ক্যাপ ও ব্রিজ।', 'Precision-crafted natural-looking Zirconia & PFM crowns by Prosthodontics specialist.', 4),
  ('ফিক্সড ব্রিজ ও কমপ্লিট ডেনচার (নকল দাঁত)', 'Fixed Bridge & Flexible Denture', 'prosthodontics', 8000, 28000, 50, 'হারানো দাঁত প্রতিস্থাপনে আরামদায়ক ফ্লেক্সিবল ডেনচার ও ফিক্সড ব্রিজ।', 'Custom prosthodontic bridges and comfortable complete or partial dentures.', 5),
  ('ডেন্টাল ইমপ্ল্যান্ট প্রস্থেসিস', 'Dental Implant Restoration', 'prosthodontics', 30000, 55000, 60, 'পাশের দাঁত না কেটে স্থায়ীভাবে নতুন দাঁত প্রতিস্থাপন।', 'Permanent titanium tooth root & crown restoration.', 6),
  ('টুথ-কালারড কম্পোজিট ফিলিং', 'Tooth-Colored Laser/Composite Filling', 'cosmetic', 1200, 2500, 30, 'দাঁতের রঙের সাথে শতভাগ মিল রেখে ভাঙা বা ক্ষয়ে যাওয়া দাঁতের স্থায়ী ফিলিং।', 'Seamless aesthetic composite bonding & cavity restoration.', 7),
  ('ব্যথামুক্ত আক্কেল দাঁত সার্জারি ও এক্সট্রাকশন', 'Painless Wisdom Tooth Surgery', 'surgery', 2000, 5000, 40, 'জীবাণুমুক্ত পরিবেশে সম্পূর্ণ নিরাপদ ও কম ব্যথায় জটিল দাঁত অপসারণ।', 'Safe, sterile minor oral surgery and atraumatic tooth extraction.', 8),
  ('স্মাইল ডিজাইন ও টিথ হোয়াইটেনিং', 'Smile Design & Teeth Whitening', 'cosmetic', 5000, 12000, 45, 'হলদেটে দাঁত উজ্জ্বল সাদা করা ও নিখুঁত স্মাইল মেকওভার।', 'Professional clinical whitening and aesthetic veneer smile makeover.', 9)
) as v(title_bn, title_en, category, price_min, price_max, duration_mins, desc_bn, desc_en, sort_order)
where not exists (select 1 from public.services limit 1);

-- Seed realistic initial demo appointments & transactions (only if empty)
do $$
declare
  v_a1 uuid;
  v_a2 uuid;
  v_a3 uuid;
begin
  if not exists (select 1 from public.appointments limit 1) then
    insert into public.appointments (serial_no, patient_name, patient_phone, patient_age, chamber_id, service_name, appointment_date, appointment_time, status, call_status, call_log_note, total_fee, paid_amount, next_visit_date, next_visit_note, notes, tooth_chart, prescription)
    values
      (1, 'মোঃ রফিকুল আলম', '01711223344', 42, 'islam-dental', 'জিরকোনিয়া ও পোরসেলিন ক্যাপ / ক্রাউন', current_date, '17:30', 'confirmed', 'confirmed_press_1', 'পেশেন্ট ১ চেপে নিশ্চিত করেছেন: আজ আসবো (Approved)', 12000, 5000, current_date + 7, 'ফাইনাল জিরকোনিয়া ক্যাপ ডেলিভারি', 'উপরের ডান পাশের মাড়ির দাঁতে রুট ক্যানেল সম্পন্ন, আজ মাপ নেওয়া হবে।', '{"16":{"status":"crown","note":"Zirconia Crown Prep"},"15":{"status":"rct","note":"RCT Completed"}}'::jsonb, '{"complaints":"Broken upper right molar post-RCT","diagnosis":"Endodontically treated #16 requiring full-coverage Zirconia crown","medicines":[{"name":"Tab. Napa Extend 665mg","dose":"1+0+1","duration":"3 দিন (ভরা পেটে)"},{"name":"Mouthwash Oroclean","dose":"২ চামচ কুসুম গরম পানিতে কুলি","duration":"৭ দিন"}],"advice":"শক্ত খাবার ডান পাশে চিবাবেন না। ৭ দিন পর ক্যাপ বসানো হবে।"}'::jsonb)
    returning id into v_a1;

    insert into public.appointments (serial_no, patient_name, patient_phone, patient_age, chamber_id, service_name, appointment_date, appointment_time, status, call_status, call_log_note, total_fee, paid_amount, next_visit_date, next_visit_note, notes)
    values
      (2, 'সাদিয়া সুলতানা', '01819556677', 27, 'islam-dental', 'রুট ক্যানেল ট্রিটমেন্ট (RCT)', current_date, '18:15', 'pending', 'not_called', '', 5500, 2000, current_date + 4, '২য় সিটিং অবচুরেশন', 'ঠান্ডা বা গরম পানি খেলে তীব্র ব্যথা অনুভব করেন।')
    returning id into v_a2;

    insert into public.appointments (serial_no, patient_name, patient_phone, patient_age, chamber_id, service_name, appointment_date, appointment_time, status, call_status, call_log_note, total_fee, paid_amount, notes)
    values
      (3, 'আব্দুল করিম মুন্সী', '01912889900', 58, 'abedin-dental', 'ফিক্সড ব্রিজ ও কমপ্লিট ডেনচার (নকল দাঁত)', current_date + 1, '19:00', 'pending', 'not_called', '', 18000, 8000, 'নিচের পাটির পার্শিয়াল ফ্লেক্সিবল ডেনচার ট্রায়াল।')
    returning id into v_a3;

    insert into public.transactions (tx_date, tx_type, category, amount, appointment_id, patient_name, note)
    values
      (current_date, 'income', 'পেশেন্ট পেমেন্ট (অগ্রিম)', 5000, v_a1, 'মোঃ রফিকুল আলম', 'জিরকোনিয়া ক্রাউন অগ্রিম'),
      (current_date, 'income', 'পেশেন্ট পেমেন্ট (১ম সিটিং)', 2000, v_a2, 'সাদিয়া সুলতানা', 'রুট ক্যানেল শুরু'),
      (current_date - 2, 'income', 'পেশেন্ট পেমেন্ট', 8000, v_a3, 'আব্দুল করিম মুন্সী', 'ডেনচার অর্ডার অগ্রিম'),
      (current_date - 3, 'expense', 'ডেন্টাল ল্যাব বিল (ক্যাপ/ডেনচার)', 3500, null, '', 'জিরকোনিয়া ও ডেনচার ল্যাব চার্জ'),
      (current_date - 5, 'expense', 'মেটেরিয়াল ও যন্ত্রপাতি', 2200, null, '', 'কম্পোজিট রেজিন, গ্লাভস ও অ্যানেস্থেটিক কার্টিজ');
  end if;
end $$;

-- RPC 1: Verify Admin Password
create or replace function public.verify_admin(p_pass text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select private.check_admin(p_pass);
$$;
grant execute on function public.verify_admin(text) to anon, authenticated;

-- RPC 2: Public Queue Summary
create or replace function public.get_queue_summary(p_date date default current_date, p_chamber_id text default 'islam-dental')
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'total_today', count(*),
    'confirmed_today', count(*) filter (where status in ('confirmed','completed')),
    'completed_today', count(*) filter (where status = 'completed')
  )
  from public.appointments
  where appointment_date = coalesce(p_date, current_date)
    and chamber_id = coalesce(p_chamber_id, 'islam-dental')
    and status <> 'cancelled';
$$;
grant execute on function public.get_queue_summary(date, text) to anon, authenticated;

-- RPC 3: Public Book Appointment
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
begin
  v_clean_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  if length(trim(coalesce(p_name, ''))) < 2 or length(v_clean_phone) < 10 then
    raise exception 'অনুগ্রহ করে সঠিক নাম এবং মোবাইল নম্বর দিন।';
  end if;

  select coalesce(max(serial_no), 0) + 1 into v_serial
  from public.appointments
  where appointment_date = p_date and chamber_id = coalesce(p_chamber_id, 'islam-dental');

  insert into public.appointments (
    serial_no, patient_name, patient_phone, patient_age,
    chamber_id, service_name, appointment_date, appointment_time,
    total_fee, notes
  )
  values (
    v_serial, trim(p_name), v_clean_phone, p_age,
    coalesce(p_chamber_id, 'islam-dental'), coalesce(p_service_name, 'কনসালটেশন'),
    p_date, coalesce(p_time, '17:30'),
    coalesce(p_fee, 500), coalesce(p_notes, '')
  )
  returning id into v_id;

  update public.clinic_state set updated_at = now() where id = 1;

  return jsonb_build_object(
    'id', v_id,
    'serial_no', v_serial,
    'patient_name', trim(p_name),
    'chamber_id', coalesce(p_chamber_id, 'islam-dental'),
    'appointment_date', p_date,
    'appointment_time', coalesce(p_time, '17:30')
  );
end;
$$;
grant execute on function public.book_appointment(text, text, int, text, text, date, text, numeric, text) to anon, authenticated;

-- RPC 4: Patient Check Own Booking by Phone
create or replace function public.check_my_booking(p_phone text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  from (
    select id, serial_no, patient_name, chamber_id, service_name,
           appointment_date, appointment_time, status, call_status,
           total_fee, paid_amount, next_visit_date, next_visit_note
    from public.appointments
    where length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 10
      and right(regexp_replace(patient_phone, '\D', '', 'g'), 10) = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    order by appointment_date desc, serial_no asc
    limit 10
  ) t;
$$;
grant execute on function public.check_my_booking(text) to anon, authenticated;

-- RPC 5: IVR Keypress / Call Status Handler (1 = Approve/Confirm, 2 = Reschedule)
create or replace function public.record_ivr_response(
  p_appointment_id uuid,
  p_digit text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_call_status text;
  v_note text;
  v_res jsonb;
begin
  if p_digit = '1' then
    v_status := 'confirmed';
    v_call_status := 'confirmed_press_1';
    v_note := coalesce(p_note, 'পেশেন্ট কলে ১ চেপে নিশ্চিত করেছেন: আসবো (Approved)');
  elsif p_digit = '2' then
    v_status := 'reschedule_requested';
    v_call_status := 'declined_press_2';
    v_note := coalesce(p_note, 'পেশেন্ট কলে ২ চেপেছেন: আজ আসতে পারবেন না / তারিখ পরিবর্তন');
  elsif p_digit = 'calling' then
    v_call_status := 'calling';
    v_note := coalesce(p_note, 'অটোমেটিক ভয়েস কল চলছে...');
  else
    v_call_status := 'no_answer';
    v_note := coalesce(p_note, 'কল রিসিভ করেননি / উত্তর মেলেনি');
  end if;

  update public.appointments
  set
    status = coalesce(v_status, status),
    call_status = v_call_status,
    last_called_at = now(),
    call_log_note = v_note
  where id = p_appointment_id
  returning jsonb_build_object(
    'id', id,
    'patient_name', patient_name,
    'status', status,
    'call_status', call_status,
    'call_log_note', call_log_note
  ) into v_res;

  update public.clinic_state set updated_at = now() where id = 1;
  return coalesce(v_res, '{}'::jsonb);
end;
$$;
grant execute on function public.record_ivr_response(uuid, text, text) to anon, authenticated;

-- RPC 6: Admin Full Dashboard Data (Single Fast Roundtrip)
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
    'appointments', coalesce((select jsonb_agg(row_to_json(a)) from (select * from public.appointments order by appointment_date desc, serial_no asc) a), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(row_to_json(t)) from (select * from public.transactions order by tx_date desc, created_at desc) t), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(row_to_json(s)) from (select * from public.services order by sort_order asc, title_en asc) s), '[]'::jsonb),
    'chambers', coalesce((select jsonb_agg(row_to_json(c)) from (select * from public.chambers order by is_primary desc) c), '[]'::jsonb),
    'clinic_state', (select row_to_json(cs) from public.clinic_state cs where id = 1),
    'twilio', jsonb_build_object('sid', coalesce(v_sec.twilio_sid, ''), 'from', coalesce(v_sec.twilio_from, ''), 'webhook_base', coalesce(v_sec.webhook_base, ''), 'configured', coalesce(v_sec.has_token, false))
  );
end;
$$;
grant execute on function public.admin_get_all(text) to anon, authenticated;

-- RPC 7: Admin Upsert Appointment + Auto-Sync Payment Delta to Transactions Ledger
create or replace function public.admin_upsert_appointment(p_pass text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_old_paid numeric := 0;
  v_new_paid numeric := coalesce((p_data->>'paid_amount')::numeric, 0);
  v_diff numeric;
  v_serial int;
  v_date date := coalesce((p_data->>'appointment_date')::date, current_date);
  v_chamber text := coalesce(p_data->>'chamber_id', 'islam-dental');
  v_res jsonb;
begin
  if not private.check_admin(p_pass) then
    raise exception 'Unauthorized';
  end if;

  if nullif(p_data->>'id', '') is not null then
    v_id := (p_data->>'id')::uuid;
    select coalesce(paid_amount, 0) into v_old_paid from public.appointments where id = v_id;

    update public.appointments set
      patient_name = coalesce(p_data->>'patient_name', patient_name),
      patient_phone = coalesce(p_data->>'patient_phone', patient_phone),
      patient_age = coalesce((nullif(p_data->>'patient_age', ''))::int, patient_age),
      chamber_id = coalesce(p_data->>'chamber_id', chamber_id),
      service_name = coalesce(p_data->>'service_name', service_name),
      appointment_date = coalesce((nullif(p_data->>'appointment_date', ''))::date, appointment_date),
      appointment_time = coalesce(p_data->>'appointment_time', appointment_time),
      status = coalesce(p_data->>'status', status),
      call_status = coalesce(p_data->>'call_status', call_status),
      call_log_note = coalesce(p_data->>'call_log_note', call_log_note),
      total_fee = coalesce((nullif(p_data->>'total_fee', ''))::numeric, total_fee),
      paid_amount = v_new_paid,
      next_visit_date = (nullif(p_data->>'next_visit_date', ''))::date,
      next_visit_note = coalesce(p_data->>'next_visit_note', next_visit_note),
      notes = coalesce(p_data->>'notes', notes),
      tooth_chart = coalesce(p_data->'tooth_chart', tooth_chart),
      prescription = coalesce(p_data->'prescription', prescription)
    where id = v_id
    returning row_to_json(appointments)::jsonb into v_res;
  else
    select coalesce(max(serial_no), 0) + 1 into v_serial
    from public.appointments where appointment_date = v_date and chamber_id = v_chamber;

    insert into public.appointments (
      serial_no, patient_name, patient_phone, patient_age, chamber_id, service_name,
      appointment_date, appointment_time, status, total_fee, paid_amount,
      next_visit_date, next_visit_note, notes, tooth_chart, prescription
    ) values (
      v_serial,
      coalesce(p_data->>'patient_name', 'Patient'),
      coalesce(p_data->>'patient_phone', ''),
      (nullif(p_data->>'patient_age', ''))::int,
      v_chamber,
      coalesce(p_data->>'service_name', 'কনসালটেশন'),
      v_date,
      coalesce(p_data->>'appointment_time', '17:30'),
      coalesce(p_data->>'status', 'confirmed'),
      coalesce((nullif(p_data->>'total_fee', ''))::numeric, 0),
      v_new_paid,
      (nullif(p_data->>'next_visit_date', ''))::date,
      coalesce(p_data->>'next_visit_note', ''),
      coalesce(p_data->>'notes', ''),
      coalesce(p_data->'tooth_chart', '{}'::jsonb),
      coalesce(p_data->'prescription', '{}'::jsonb)
    )
    returning id, row_to_json(appointments)::jsonb into v_id, v_res;
  end if;

  v_diff := v_new_paid - v_old_paid;
  if v_diff > 0 and coalesce((p_data->>'skip_auto_tx')::boolean, false) = false then
    insert into public.transactions (tx_date, tx_type, category, amount, appointment_id, patient_name, note)
    values (current_date, 'income', 'পেশেন্ট পেমেন্ট', v_diff, v_id, coalesce(p_data->>'patient_name', ''), coalesce(p_data->>'service_name', ''));
  end if;

  update public.clinic_state set updated_at = now() where id = 1;
  return v_res;
end;
$$;
grant execute on function public.admin_upsert_appointment(text, jsonb) to anon, authenticated;

-- RPC 8: Admin Delete Appointment
create or replace function public.admin_delete_appointment(p_pass text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.check_admin(p_pass) then raise exception 'Unauthorized'; end if;
  delete from public.appointments where id = p_id;
  update public.clinic_state set updated_at = now() where id = 1;
  return true;
end;
$$;
grant execute on function public.admin_delete_appointment(text, uuid) to anon, authenticated;

-- RPC 9: Admin Transactions (Income & Expense)
create or replace function public.admin_add_transaction(p_pass text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_res jsonb;
begin
  if not private.check_admin(p_pass) then raise exception 'Unauthorized'; end if;
  insert into public.transactions (tx_date, tx_type, category, amount, patient_name, note)
  values (
    coalesce((nullif(p_data->>'tx_date', ''))::date, current_date),
    coalesce(p_data->>'tx_type', 'expense'),
    coalesce(p_data->>'category', 'অন্যান্য খরচ'),
    coalesce((p_data->>'amount')::numeric, 0),
    coalesce(p_data->>'patient_name', ''),
    coalesce(p_data->>'note', '')
  )
  returning row_to_json(transactions)::jsonb into v_res;
  update public.clinic_state set updated_at = now() where id = 1;
  return v_res;
end;
$$;
grant execute on function public.admin_add_transaction(text, jsonb) to anon, authenticated;

create or replace function public.admin_delete_transaction(p_pass text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.check_admin(p_pass) then raise exception 'Unauthorized'; end if;
  delete from public.transactions where id = p_id;
  update public.clinic_state set updated_at = now() where id = 1;
  return true;
end;
$$;
grant execute on function public.admin_delete_transaction(text, uuid) to anon, authenticated;

-- RPC 10: Admin Services Pricing CRUD
create or replace function public.admin_save_service(p_pass text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_res jsonb;
begin
  if not private.check_admin(p_pass) then raise exception 'Unauthorized'; end if;
  if nullif(p_data->>'id', '') is not null then
    update public.services set
      title_bn = coalesce(p_data->>'title_bn', title_bn),
      title_en = coalesce(p_data->>'title_en', title_en),
      category = coalesce(p_data->>'category', category),
      price_min = coalesce((nullif(p_data->>'price_min', ''))::int, price_min),
      price_max = (nullif(p_data->>'price_max', ''))::int,
      duration_mins = coalesce((nullif(p_data->>'duration_mins', ''))::int, duration_mins),
      desc_bn = coalesce(p_data->>'desc_bn', desc_bn),
      desc_en = coalesce(p_data->>'desc_en', desc_en),
      sort_order = coalesce((nullif(p_data->>'sort_order', ''))::int, sort_order)
    where id = (p_data->>'id')::uuid
    returning row_to_json(services)::jsonb into v_res;
  else
    insert into public.services (title_bn, title_en, category, price_min, price_max, duration_mins, desc_bn, desc_en, sort_order)
    values (
      coalesce(p_data->>'title_bn', 'নতুন সার্ভিস'),
      coalesce(p_data->>'title_en', 'New Service'),
      coalesce(p_data->>'category', 'general'),
      coalesce((nullif(p_data->>'price_min', ''))::int, 500),
      (nullif(p_data->>'price_max', ''))::int,
      coalesce((nullif(p_data->>'duration_mins', ''))::int, 30),
      coalesce(p_data->>'desc_bn', ''),
      coalesce(p_data->>'desc_en', ''),
      coalesce((nullif(p_data->>'sort_order', ''))::int, 99)
    )
    returning row_to_json(services)::jsonb into v_res;
  end if;
  update public.clinic_state set updated_at = now() where id = 1;
  return v_res;
end;
$$;
grant execute on function public.admin_save_service(text, jsonb) to anon, authenticated;

create or replace function public.admin_delete_service(p_pass text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.check_admin(p_pass) then raise exception 'Unauthorized'; end if;
  delete from public.services where id = p_id;
  update public.clinic_state set updated_at = now() where id = 1;
  return true;
end;
$$;
grant execute on function public.admin_delete_service(text, uuid) to anon, authenticated;

-- RPC 11: Admin Update Live Queue, Chambers & Auto-Call Settings
create or replace function public.admin_update_clinic_state(p_pass text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_res jsonb;
begin
  if not private.check_admin(p_pass) then raise exception 'Unauthorized'; end if;
  update public.clinic_state set
    active_chamber_id = coalesce(p_data->>'active_chamber_id', active_chamber_id),
    current_serial = coalesce((nullif(p_data->>'current_serial', ''))::int, current_serial),
    queue_status = coalesce(p_data->>'queue_status', queue_status),
    notice_bn = coalesce(p_data->>'notice_bn', notice_bn),
    notice_en = coalesce(p_data->>'notice_en', notice_en),
    auto_call_enabled = coalesce((p_data->>'auto_call_enabled')::boolean, auto_call_enabled),
    call_lead_minutes = coalesce((nullif(p_data->>'call_lead_minutes', ''))::int, call_lead_minutes),
    ivr_script_bn = coalesce(p_data->>'ivr_script_bn', ivr_script_bn),
    updated_at = now()
  where id = 1
  returning row_to_json(clinic_state)::jsonb into v_res;
  return v_res;
end;
$$;
grant execute on function public.admin_update_clinic_state(text, jsonb) to anon, authenticated;

-- RPC 12: Admin Save & Read Twilio Credentials (Server-side outbound IVR calls)
create or replace function public.admin_save_twilio(
  p_pass text,
  p_sid text,
  p_token text,
  p_from text,
  p_webhook text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.check_admin(p_pass) then raise exception 'Unauthorized'; end if;
  update private.secrets set
    twilio_sid = coalesce(p_sid, twilio_sid),
    twilio_token = case when length(coalesce(p_token, '')) > 0 then p_token else twilio_token end,
    twilio_from = coalesce(p_from, twilio_from),
    webhook_base = coalesce(p_webhook, webhook_base)
  where id = 1;
  return true;
end;
$$;
grant execute on function public.admin_save_twilio(text, text, text, text, text) to anon, authenticated;

create or replace function public.admin_get_twilio(p_pass text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_sec record;
begin
  if not private.check_admin(p_pass) then raise exception 'Unauthorized'; end if;
  select twilio_sid, twilio_token, twilio_from, webhook_base into v_sec from private.secrets where id = 1;
  return jsonb_build_object(
    'sid', coalesce(v_sec.twilio_sid, ''),
    'token', coalesce(v_sec.twilio_token, ''),
    'from', coalesce(v_sec.twilio_from, ''),
    'webhook_base', coalesce(v_sec.webhook_base, ''),
    'ivr_script_bn', (select ivr_script_bn from public.clinic_state where id = 1)
  );
end;
$$;
grant execute on function public.admin_get_twilio(text) to anon, authenticated;
