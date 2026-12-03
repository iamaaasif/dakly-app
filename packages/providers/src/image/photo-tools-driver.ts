import type { PhotoToolsInput } from '@dakly/contracts/social';

export type PhotoToolsRequest = Pick<PhotoToolsInput, 'shape' | 'removeBackground'> & {
  photo: Uint8Array;
  logo?: Uint8Array;
  pricePoisha?: number;
};

export type PhotoToolsDriver = {
  edit(input: PhotoToolsRequest): Promise<Uint8Array>;
};
