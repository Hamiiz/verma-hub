let botReady = false;

export function isBotReady(): boolean {
  return botReady;
}

export function setBotReady(ready: boolean): void {
  botReady = ready;
}
