import "reflect-metadata";
import "./env.js";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";

// The API as its own NestJS server (apps/api). Controllers and providers are registered in AppModule.
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Express sends X-Powered-By by default: no need to name the framework to every scanner.
  app.disable("x-powered-by");
  // API_PORT, not PORT: in development the root .env is shared with the web app, whose port is PORT. In production
  // PORT is the fallback, for hosts that inject it (Heroku, Cloud Run, Railway).
  const port = Number(process.env.API_PORT || (process.env.NODE_ENV === "production" && process.env.PORT) || 4000);
  // This machine only, unless NODE_ENV is production (the Dockerfile sets it): `dev` isn't reachable from the network.
  // 127.0.0.1, not localhost: in a container without IPv6, localhost is ::1 here but 127.0.0.1 for the web app's fetch.
  if (process.env.NODE_ENV === "production") await app.listen(port);
  else await app.listen(port, "127.0.0.1");
  console.log(`API listening on http://localhost:${port}`);
}

void bootstrap();
