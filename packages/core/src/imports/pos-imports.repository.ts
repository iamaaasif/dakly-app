import { Injectable } from '@nestjs/common';

import { KindImportsRepository } from './imports.repository';

@Injectable()
export class PosImportsRepository extends KindImportsRepository {
  protected readonly kind = 'pos_csv';
}
