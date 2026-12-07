import { createApp } from './app';
import { bootstrap } from './bootstrap';
import { config } from './config';
import { startWorker } from './worker';

async function main() {
  const { deps, llm, redis } = await bootstrap();
  createApp(deps).listen(config.port, () => console.log(`PitchPilot API on http://localhost:${config.port}`));
  // On a single small EC2 box you can run the worker in the same process.
  if (config.runWorkerInline) startWorker(deps, llm, redis);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
