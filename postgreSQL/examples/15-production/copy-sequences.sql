-- Run on the OLD server after writes have stopped: prints one setval() per sequence for the NEW server.
SELECT format('SELECT setval(%L, %s, true);', schemaname || '.' || sequencename, last_value)
FROM pg_sequences
WHERE schemaname = 'app' AND last_value IS NOT NULL;
