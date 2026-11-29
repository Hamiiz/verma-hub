let migrationsReady = false;
let jobsReady = false;

export function isMigrationsReady(): boolean {
  return migrationsReady;
}

export function isJobsReady(): boolean {
  return jobsReady;
}

export function markMigrationsReady(): void {
  migrationsReady = true;
}

export function markJobsReady(): void {
  jobsReady = true;
}
