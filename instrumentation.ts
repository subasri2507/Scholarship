// KAN-17: validate configuration once at server start so a bad AUTH_SECRET stops the deploy immediately.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { authSecret } = await import("./lib/secret");
    authSecret();
  }
}
