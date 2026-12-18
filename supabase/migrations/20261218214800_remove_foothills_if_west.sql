-- Dillon 2026-12-18: only 10 stores. Foothills and Idaho Falls West were guesses.
delete from public.stores where id in ('foothills','if-west');
