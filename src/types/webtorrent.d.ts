declare module 'webtorrent' {
  import type { EventEmitter } from 'events';

  export interface WebTorrentFile extends EventEmitter {
    readonly name: string;
    readonly path: string;
    readonly length: number;
    readonly downloaded: number;
    readonly progress: number;
    readonly type: string;
    readonly streamURL: string;
    select(priority?: number): void;
    deselect(): void;
    streamTo(elem: HTMLVideoElement | HTMLAudioElement | string): HTMLMediaElement;
    blob(): Promise<Blob>;
    getBlobURL?(cb: (err: Error | null, url?: string) => void): void;
  }

  export interface Torrent extends EventEmitter {
    readonly infoHash: string;
    readonly magnetURI: string;
    readonly name: string;
    readonly files: WebTorrentFile[];
    readonly downloaded: number;
    readonly uploaded: number;
    readonly downloadSpeed: number;
    readonly uploadSpeed: number;
    readonly progress: number;
    readonly ratio: number;
    readonly numPeers: number;
    readonly ready: boolean;
    readonly done: boolean;
    readonly destroyed?: boolean;
    destroy(opts?: { destroyStore?: boolean }, cb?: () => void): void;
  }

  export interface TorrentOptions {
    announce?: string[];
    maxWebConns?: number;
    strategy?: 'rarest' | 'sequential';
    destroyStoreOnDestroy?: boolean;
    paused?: boolean;
  }

  export interface WebTorrentServer {
    listen(port?: number, cb?: () => void): void;
    close(cb?: () => void): void;
    destroy(cb?: () => void): void;
  }

  export default class WebTorrent extends EventEmitter {
    readonly torrents: Torrent[];
    readonly downloadSpeed: number;
    readonly uploadSpeed: number;
    readonly progress: number;
    readonly ratio: number;
    readonly ready: boolean;
    readonly destroyed: boolean;

    constructor(opts?: {
      maxConns?: number;
      tracker?: boolean | Record<string, unknown>;
      dht?: boolean;
      lsd?: boolean;
      utp?: boolean;
      webSeeds?: boolean;
    });

    add(
      torrentId: string,
      opts?: TorrentOptions | ((torrent: Torrent) => void),
      ontorrent?: (torrent: Torrent) => void
    ): Torrent;
    get(torrentId: string): Promise<Torrent | null>;
    remove(torrentId: string, opts?: { destroyStore?: boolean }, cb?: () => void): void;
    createServer(opts?: { controller?: ServiceWorkerRegistration; origin?: string | false }): WebTorrentServer;
    destroy(cb?: (err?: Error) => void): void;
  }
}
