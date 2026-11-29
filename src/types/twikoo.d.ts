declare module 'twikoo' {
  export interface TwikooInitOptions {
    envId: string;
    el: string | HTMLElement;
    region?: string;
    path?: string;
    lang?: string;
    onCommentLoaded?: () => void;
  }

  export function init(options: TwikooInitOptions): Promise<void>;
  export default init;
}
