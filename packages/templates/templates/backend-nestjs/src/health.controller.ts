import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { health } from "./health.js";

@Controller("health")
export class HealthController {
  @Get()
  async check() {
    const status = await health();
    if (!status.ok) throw new ServiceUnavailableException(status);
    return status;
  }
}
