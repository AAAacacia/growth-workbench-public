// Stop the desktop-only child when the tray process closes its input pipe.
process.stdin.once('end', () => process.exit(0));
process.stdin.resume();
await import('./server.mjs');
