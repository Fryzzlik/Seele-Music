UPDATE volna_listening_days SET day=20788 WHERE day=20787;
--> statement-breakpoint
INSERT INTO volna_listening_days(account_id,day,listening_ms) SELECT p.account_id,-2026,p.listening_ms-coalesce(d.total,0) FROM volna_listener_profiles p LEFT JOIN (SELECT account_id,sum(listening_ms) AS total FROM volna_listening_days GROUP BY account_id) d ON d.account_id=p.account_id WHERE p.listening_ms<>coalesce(d.total,0);
