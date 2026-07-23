export interface NotificationChannel {
  readonly kind: "sse" | "websocket";
  publish(topic: string, payload: unknown): Promise<void>;
}
