-- Mostrador: cuentas de la demostración. Personas y correos ficticios (el dominio .demo no existe).
-- La lista sale de public.demo_personas(); los negocios los arma public.restaurar_demo().
-- Contraseña común de la demo: mostrador-demo-2026 (la usan los botones "Entrar como…").

do $$
declare
  p record;
  v_id uuid;
begin
  for p in select d.correo from public.demo_personas() d loop
    v_id := md5('mostrador:usuario:' || p.correo)::uuid;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p.correo,
            extensions.crypt('mostrador-demo-2026', extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', p.correo, 'email_verified', true),
            'email', now(), now(), now());
  end loop;
end $$;

select public.restaurar_demo();
