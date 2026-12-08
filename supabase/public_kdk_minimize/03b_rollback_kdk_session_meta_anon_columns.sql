-- PUBLIC KDK 외부 공개 정보 최소화 — 03b Migration B 롤백(anon 테이블 단위 SELECT 복원)
--   · 02b 가 바꾼 anon SELECT 만 되돌린다: 컬럼 7개 SELECT 회수 → 테이블 단위 SELECT 재부여(guest_fee 포함 원상).
--   · authenticated · service_role · anon 쓰기 권한 · RLS · 정책 · 데이터 · Realtime publication 은 건드리지 않음(전후 지문 비교).
--   · 한 트랜잭션: 사전 조건 확인 → 되돌리기 → 같은 트랜잭션 안에서 검증. 실패 시 전체 취소.
--   · Migration A 도 되돌릴 때는 이 파일을 먼저 실행한 뒤 03 을 실행한다.
--   · 마지막 결과 표 1개: 커밋 후 상태 요약(모든 ok = true 기대).
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create function pg_temp.pkm_b_snap() returns jsonb language sql as $f$
  select jsonb_build_object(
    'auth', jsonb_build_array(has_table_privilege('authenticated', 'public.kdk_session_meta', 'select'),
                              has_table_privilege('authenticated', 'public.kdk_session_meta', 'insert'),
                              has_table_privilege('authenticated', 'public.kdk_session_meta', 'update'),
                              has_table_privilege('authenticated', 'public.kdk_session_meta', 'delete')),
    'svc',  jsonb_build_array(has_table_privilege('service_role', 'public.kdk_session_meta', 'select'),
                              has_table_privilege('service_role', 'public.kdk_session_meta', 'insert'),
                              has_table_privilege('service_role', 'public.kdk_session_meta', 'update'),
                              has_table_privilege('service_role', 'public.kdk_session_meta', 'delete')),
    'anon_write', jsonb_build_array(has_table_privilege('anon', 'public.kdk_session_meta', 'insert'),
                                    has_table_privilege('anon', 'public.kdk_session_meta', 'update'),
                                    has_table_privilege('anon', 'public.kdk_session_meta', 'delete')),
    'rls',  (select jsonb_build_array(c.relrowsecurity, c.relforcerowsecurity) from pg_class c where c.oid = 'public.kdk_session_meta'::regclass),
    'pol',  (select md5(coalesce(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polroles::text || ':' ||
                                            coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ':' ||
                                            coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), '|' order by p.polname), ''))
               from pg_policy p where p.polrelid = 'public.kdk_session_meta'::regclass),
    'rows', (select count(*) from public.kdk_session_meta),
    'data', (select md5(coalesce(string_agg(m::text, '|' order by m.session_id), '')) from public.kdk_session_meta m),
    'pub',  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'kdk_session_meta'),
    'gp_exec', has_function_privilege('anon', 'public.get_public_guest_pass(text)', 'execute')
  );
$f$;
create temp table pkm_b_before on commit drop as select pg_temp.pkm_b_snap() as snap;

do $$
begin
  if has_table_privilege('anon', 'public.kdk_session_meta', 'select') then
    raise exception 'public_kdk_minimize B rollback: anon 테이블 단위 SELECT 가 이미 있음 — B 미적용이거나 이미 롤백됨, 중단';
  end if;
  if not has_column_privilege('anon', 'public.kdk_session_meta', 'session_id', 'select') then
    raise exception 'public_kdk_minimize B rollback: anon 컬럼 SELECT 없음 — 02b 적용 상태가 아님, 중단';
  end if;
end $$;

revoke select (session_id, club_id, club_schedule_id, court_count, group_courts, ticker_message, updated_at)
  on public.kdk_session_meta from anon;
grant select on public.kdk_session_meta to anon;

do $$
begin
  if not (has_table_privilege('anon', 'public.kdk_session_meta', 'select')
          and has_column_privilege('anon', 'public.kdk_session_meta', 'guest_fee', 'select')) then
    raise exception 'rollback verify B: anon 테이블 SELECT 복원 실패';
  end if;
  if exists (select 1 from pg_attribute att, aclexplode(att.attacl) a
              where att.attrelid = 'public.kdk_session_meta'::regclass and att.attacl is not null
                and a.grantee = 'anon'::regrole) then
    raise exception 'rollback verify B: anon 컬럼 단위 권한이 남음';
  end if;
  if pg_temp.pkm_b_snap() is distinct from (select snap from pkm_b_before) then
    raise exception 'rollback verify B: 바꾸지 말아야 할 항목이 달라짐';
  end if;
end $$;

drop function pg_temp.pkm_b_snap();
commit;

select 'RB1 anon 테이블 단위 SELECT 복원(guest_fee 포함 · 02b 적용 전 상태)' as check_name,
       has_table_privilege('anon', 'public.kdk_session_meta', 'select')
       and has_column_privilege('anon', 'public.kdk_session_meta', 'guest_fee', 'select') as ok
union all
select 'RB2 anon 컬럼 단위 권한 없음(02b 흔적 없음)',
       not exists (select 1 from pg_attribute att, aclexplode(att.attacl) a
                    where att.attrelid = 'public.kdk_session_meta'::regclass and att.attacl is not null
                      and a.grantee = 'anon'::regrole)
union all
select 'RB3 authenticated · service_role 테이블 SELECT 유지',
       has_table_privilege('authenticated', 'public.kdk_session_meta', 'select')
       and has_table_privilege('service_role', 'public.kdk_session_meta', 'select');
