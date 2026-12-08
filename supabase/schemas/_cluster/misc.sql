SELECT cron.schedule_in_database('complete-due-cleat-reservations', '*/15 * * * *', 'SELECT public.complete_due_cleat_reservations();', 'postgres', NULL, true);
