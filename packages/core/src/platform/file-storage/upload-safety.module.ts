import { Module } from '@nestjs/common';

import { ClamAvScanDriver } from '@dakly/providers/malware-scan/clam-av-scan-driver';
import { FakeMalwareScanDriver } from '@dakly/providers/malware-scan/fake-malware-scan-driver';
import type { MalwareScanDriver } from '@dakly/providers/malware-scan/malware-scan-driver';

import { loadEnv } from '../config/env';
import { MALWARE_SCAN_DRIVER, UploadSafetyService } from './upload-safety.service';

@Module({
  providers: [
    UploadSafetyService,
    {
      provide: MALWARE_SCAN_DRIVER,
      useFactory: (): MalwareScanDriver => {
        const env = loadEnv();
        if (env.NODE_ENV === 'test') return new FakeMalwareScanDriver();
        if (env.CLAMD_SOCKET_PATH) return new ClamAvScanDriver(env.CLAMD_SOCKET_PATH);
        if (env.NODE_ENV === 'production') return { scan: async () => 'unavailable' };
        return new FakeMalwareScanDriver();
      },
    },
  ],
  exports: [UploadSafetyService],
})
export class UploadSafetyModule {}
