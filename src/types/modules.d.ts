declare module 'jsbarcode' {
  interface JsBarcodeOptions {
    format?: string;
    width?: number;
    height?: number;
    displayValue?: boolean;
    fontSize?: number;
    margin?: number;
    lineColor?: string;
    background?: string;
    fontOptions?: string;
  }
  function JsBarcode(element: Element | string, data: string, options?: JsBarcodeOptions): void;
  export default JsBarcode;
}
