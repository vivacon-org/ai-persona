-- YouTube now reads its access token directly from the server environment.
DELETE FROM settings
WHERE key IN ('connection.youtube', 'lock.connection.youtube', 'analytics.youtube.initialized');
