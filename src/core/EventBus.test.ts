import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './EventBus';

type Events = {
  'score:changed': { total: number };
  'level:started': undefined;
};

describe('EventBus', () => {
  it('notifies a handler registered with on() when the event is emitted', () => {
    const bus = new EventBus<Events>();
    const handler = vi.fn();

    bus.on('score:changed', handler);
    bus.emit('score:changed', { total: 10 });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ total: 10 });
  });

  it('stops notifying after off() or after calling the unsubscribe function', () => {
    const bus = new EventBus<Events>();
    const handler = vi.fn();

    bus.on('score:changed', handler);
    bus.off('score:changed', handler);
    bus.emit('score:changed', { total: 1 });
    expect(handler).not.toHaveBeenCalled();

    const second = vi.fn();
    const unsubscribe = bus.on('score:changed', second);
    bus.emit('score:changed', { total: 2 });
    expect(second).toHaveBeenCalledTimes(1);

    unsubscribe();
    bus.emit('score:changed', { total: 3 });
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('supports events without a payload', () => {
    const bus = new EventBus<Events>();
    const handler = vi.fn();

    bus.on('level:started', handler);
    bus.emit('level:started');

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(undefined);
  });

  it('fires once() handlers exactly once', () => {
    const bus = new EventBus<Events>();
    const handler = vi.fn();

    bus.once('score:changed', handler);
    bus.emit('score:changed', { total: 1 });
    bus.emit('score:changed', { total: 2 });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ total: 1 });
  });

  it('keeps other handlers running when one throws', () => {
    const bus = new EventBus<Events>();
    const boom = vi.fn(() => {
      throw new Error('handler exploded');
    });
    const survivor = vi.fn();

    bus.on('score:changed', boom);
    bus.on('score:changed', survivor);

    expect(() => bus.emit('score:changed', { total: 5 })).not.toThrow();
    expect(survivor).toHaveBeenCalledWith({ total: 5 });
  });

  it('tracks listener counts and clears everything', () => {
    const bus = new EventBus<Events>();

    bus.on('score:changed', () => undefined);
    bus.on('level:started', () => undefined);
    expect(bus.listenerCount('score:changed')).toBe(1);
    expect(bus.size).toBe(2);

    bus.clear();
    expect(bus.size).toBe(0);
    expect(bus.listenerCount('score:changed')).toBe(0);
  });
});
