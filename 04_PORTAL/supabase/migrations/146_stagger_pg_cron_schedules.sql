-- pg_cron ジョブの実行時刻分散（2026-12-14）
--
-- 背景:
--   dispatch-edge-cloud-worker (*/5 * * * *) が毎時 00, 05, 10, 15, ... 分に起動する一方、
--   他のほぼ全ジョブも5の倍数分（00, 10, 15, 35, 40分）に集中していた。
--   2026-12-13 20:35 JST には bot-watch-check-2000 と dispatch-edge-cloud-worker が同時起動して
--   job startup timeout が発生している。
--   ジョブの意味・目的・実行順序は変えず、5の倍数分を避けて +2分 ずらすことで同時起動の競合を回避する。

SELECT cron.unschedule('bot-backup-weekly-recruit') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bot-backup-weekly-recruit');
SELECT cron.schedule('bot-backup-weekly-recruit', '17 3 * * 3', $$SELECT public.cron_bot_backup('weekly_recruit', 30)$$);

SELECT cron.unschedule('bot-backup-event-notify-fri') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bot-backup-event-notify-fri');
SELECT cron.schedule('bot-backup-event-notify-fri', '17 10 * * 5', $$SELECT public.cron_bot_backup('event_notify', 30)$$);

SELECT cron.unschedule('bot-backup-event-notify-weekend') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bot-backup-event-notify-weekend');
SELECT cron.schedule('bot-backup-event-notify-weekend', '17 8 * * 0,6', $$SELECT public.cron_bot_backup('event_notify', 30)$$);

SELECT cron.unschedule('bot-watch-weekly-recruit') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bot-watch-weekly-recruit');
SELECT cron.schedule('bot-watch-weekly-recruit', '42 3 * * 3', $$SELECT public.cron_bot_watch('weekly_recruit', 45)$$);

SELECT cron.unschedule('bot-watch-event-notify-fri') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bot-watch-event-notify-fri');
SELECT cron.schedule('bot-watch-event-notify-fri', '42 10 * * 5', $$SELECT public.cron_bot_watch('event_notify', 45)$$);

SELECT cron.unschedule('bot-watch-event-notify-weekend') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bot-watch-event-notify-weekend');
SELECT cron.schedule('bot-watch-event-notify-weekend', '42 8 * * 0,6', $$SELECT public.cron_bot_watch('event_notify', 45)$$);

SELECT cron.unschedule('bot-watch-check-2000') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bot-watch-check-2000');
SELECT cron.schedule('bot-watch-check-2000', '37 11 * * 0,6', $$SELECT public.cron_bot_watch('check_2000', 40)$$);

SELECT cron.unschedule('legacy-article-reanalysis') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'legacy-article-reanalysis');
SELECT cron.schedule('legacy-article-reanalysis', '12 19 * * *', $$SELECT public.enqueue_legacy_reanalysis(20)$$);

SELECT cron.unschedule('purge-old-edge-tasks') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge-old-edge-tasks');
SELECT cron.schedule('purge-old-edge-tasks', '2 17 * * 0', $$SELECT public.purge_old_edge_tasks(60)$$);

SELECT cron.unschedule('purge-old-analytics-and-revisions') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge-old-analytics-and-revisions');
SELECT cron.schedule('purge-old-analytics-and-revisions', '17 17 * * 0', $$SELECT public.purge_old_analytics_and_revisions(60, 90, 90, 30)$$);
