import "reflect-metadata";
import "./env.js";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";

// The API as its own NestJS server (apps/api). Controllers and providers are registered in AppModule.
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`API listening on http://localhost:${port}`);
}

void bootstrap();
