// A synthetic two-leg route. The same weather and forecast rolls are used in each arm.
export const SYNTHETIC = true;
export const PLACEHOLDER = false;
export const defaultConfig = { accuracy: 0.60, legs: 2 };
export function simulateRun({ rng, config, policy }) {
  const picks = [];
  let safe = true;
  for (let i = 0; i < config.legs; i++) {
    const safeRoute = rng.int(2);
    const predicted = rng.chance(config.accuracy) ? safeRoute : 1 - safeRoute;
    const choice = policy.name === 'greedy' ? predicted : rng.int(2);
    if (choice !== safeRoute) safe = false;
    picks.push(choice ? 'detour' : 'direct');
  }
  return {win:safe, length:config.legs, choices:config.legs, picks};
}
