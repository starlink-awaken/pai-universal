/**
 * PAI Universal — Plugin Registry
 *
 * Manages adapter plugin registration and lifecycle.
 */

import type { PAIPlugin, PAIAdapter, PAIContext, PluginFactory } from './types.ts';

class PluginRegistry {
  private plugins = new Map<string, PAIPlugin>();
  private adapters = new Map<string, PAIAdapter>();

  register(factory: PluginFactory): void;
  register(name: string, plugin: PAIPlugin): void;
  register(nameOrFactory: string | PluginFactory, plugin?: PAIPlugin): void {
    if (typeof nameOrFactory === 'function') {
      const p = nameOrFactory();
      this.plugins.set(p.name, p);
      return;
    }
    if (plugin) {
      this.plugins.set(nameOrFactory, plugin);
    }
  }

  unregister(name: string): void {
    this.plugins.delete(name);
    this.adapters.delete(name);
  }

  get(name: string): PAIPlugin | undefined {
    return this.plugins.get(name);
  }

  list(): string[] {
    return Array.from(this.plugins.keys());
  }

  async createAdapter(name: string, context: PAIContext): Promise<PAIAdapter> {
    const cached = this.adapters.get(name);
    if (cached) return cached;

    const plugin = this.plugins.get(name);
    if (!plugin) throw new Error(`Plugin not registered: ${name}`);

    const adapter = await plugin.createAdapter(context);
    await adapter.init(context);
    this.adapters.set(name, adapter);
    return adapter;
  }

  async destroyAdapter(name: string): Promise<void> {
    const adapter = this.adapters.get(name);
    if (adapter?.destroy) {
      await adapter.destroy();
    }
    this.adapters.delete(name);
  }

  async destroyAll(): Promise<void> {
    for (const name of this.adapters.keys()) {
      await this.destroyAdapter(name);
    }
  }
}

// Singleton registry
export const registry = new PluginRegistry();
export { PluginRegistry };
