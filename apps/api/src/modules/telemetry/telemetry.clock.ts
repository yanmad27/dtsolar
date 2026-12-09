import { Injectable } from '@nestjs/common';

/** Business clock (injectable so tests never depend on wall-clock or time of day). */
@Injectable()
export class Clock {
  now(): Date { return new Date(); }
}
