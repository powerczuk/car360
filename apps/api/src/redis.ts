/**
 * Shared ioredis client factory. BullMQ requires connections with
 * maxRetriesPerRequest=null and enableReadyCheck=false; we provide one such
 * client for queue/worker use, plus a separate publisher/subscriber pair for
 * progress pub/sub (subscriber clients can't be reused for normal commands).
 */
import { Redis } from 'ioredis';
import { config } from './config.js';

export function createQueueConnection(): Redis {
  return new Redis(config.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

export function createPublisher(): Redis {
  return new Redis(config.REDIS_URL);
}

export function createSubscriber(): Redis {
  return new Redis(config.REDIS_URL);
}
