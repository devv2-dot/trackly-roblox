-- =====================================================================
-- OUTIL DE TEST UNIQUEMENT — active un abonnement sans passer par Stripe.
-- À exécuter dans Supabase > SQL Editor. Ne pas utiliser en production.
-- Remplace l'e-mail par celui de ton compte Trackly.
-- =====================================================================

-- 1) Offre Pro ou Max pour un utilisateur :
insert into public.subscriptions (user_id, plan, status, provider, current_period_end)
select id, 'max', 'active', 'manual-test', now() + interval '30 days'
  from auth.users where email = 'ton@email.com';

-- 2) Offre Studio (crée le Studio dont tu es owner) :
-- with s as (
--   insert into public.studios (name, owner_id)
--   select 'Mon Studio', id from auth.users where email = 'ton@email.com'
--   returning id
-- )
-- insert into public.subscriptions (studio_id, plan, status, provider, current_period_end)
-- select id, 'studio', 'active', 'manual-test', now() + interval '30 days' from s;

-- Pour retirer un abonnement de test :
-- delete from public.subscriptions where provider = 'manual-test';
