import type { ResolvedConfig } from '../config/OrthodromeConfig';
import type { FileSystemAdapter } from '../storage/adapters';
import type { Logger } from '../logger';

interface MapLibreStyle {
  sources: Record<string, unknown>;
  layers: Array<{ source?: string }>;
  [key: string]: unknown;
}

/**
 * Composes the local MapLibre style as regions are added and removed.
 *
 * Mirrors the original app's approach: a base style is seeded from a template,
 * then per region a set of layers (from a layer template with placeholders) and
 * a vector `source` pointing at the region's local tile metadata are merged in.
 * Operations are idempotent — re-adding a region first strips its previous
 * layers/source — and writes are crash-safe when the filesystem adapter
 * supports `moveFile`.
 *
 * When style injection is disabled in config, every method is a no-op.
 */
export class StyleManager {
  constructor(
    private readonly config: ResolvedConfig,
    private readonly fs: FileSystemAdapter,
    private readonly logger: Logger
  ) {}

  get enabled(): boolean {
    return this.config.style.enabled;
  }

  /** Inject a region's layers + vector source into the working style. */
  async addRegion(regionId: string): Promise<void> {
    if (!this.enabled) {
      return;
    }
    const style = await this.readStyle();
    this.stripRegion(style, regionId);

    const {
      regionPlaceholder,
      layerIdPlaceholder,
      layerKeys,
      layerTemplate,
      metadataFile,
    } = this.config.style;

    const layerKey = String(layerKeys[regionId] ?? regionId);
    const rendered = JSON.stringify(layerTemplate)
      .split(regionPlaceholder)
      .join(regionId)
      .split(layerIdPlaceholder)
      .join(layerKey);

    const layers = JSON.parse(rendered) as Array<{ source?: string }>;
    for (const layer of layers) {
      style.layers.push(layer);
    }

    const metadataPath = `${this.config.regionDir(regionId)}/${metadataFile}`;
    style.sources[regionId] = {
      type: 'vector',
      url: `file://${metadataPath}`,
    };

    await this.writeStyle(style);
    this.logger.info('style: region added', {
      region: regionId,
      layers: layers.length,
    });
  }

  /** Remove a region's layers + source from the working style. */
  async removeRegion(regionId: string): Promise<void> {
    if (!this.enabled) {
      return;
    }
    const stylePath = this.config.stylePath();
    if (!stylePath || !(await this.fs.exists(stylePath))) {
      return;
    }
    const style = await this.readStyle();
    this.stripRegion(style, regionId);
    await this.writeStyle(style);
  }

  private stripRegion(style: MapLibreStyle, regionId: string): void {
    delete style.sources[regionId];
    style.layers = style.layers.filter((layer) => layer.source !== regionId);
  }

  private async readStyle(): Promise<MapLibreStyle> {
    const stylePath = this.config.stylePath();
    if (stylePath && (await this.fs.exists(stylePath))) {
      const raw = await this.fs.readFile(stylePath);
      const parsed = JSON.parse(raw) as MapLibreStyle;
      parsed.sources = parsed.sources ?? {};
      parsed.layers = parsed.layers ?? [];
      return parsed;
    }
    // Seed from the configured base template.
    const seed = JSON.parse(
      JSON.stringify(this.config.style.template)
    ) as MapLibreStyle;
    seed.sources = seed.sources ?? {};
    seed.layers = seed.layers ?? [];
    return seed;
  }

  private async writeStyle(style: MapLibreStyle): Promise<void> {
    const stylePath = this.config.stylePath();
    if (!stylePath) {
      return;
    }
    const payload = JSON.stringify(style);
    if (this.fs.moveFile) {
      const tmp = `${stylePath}.tmp`;
      await this.fs.writeFile(tmp, payload);
      await this.fs.moveFile(tmp, stylePath);
    } else {
      await this.fs.writeFile(stylePath, payload);
    }
  }
}
