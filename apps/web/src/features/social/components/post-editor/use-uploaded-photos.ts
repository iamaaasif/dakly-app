import { useState } from 'react';

import type { UploadedPostPhoto } from '../../api/upload-post-photo';

// Photos uploaded from the device in this session, plus those a saved draft already has;
// the preview and the photo list both read them.
export function useUploadedPhotos(saved: UploadedPostPhoto[] = []) {
  const [uploads, setUploads] = useState<UploadedPostPhoto[]>([]);
  return {
    photos: [...saved, ...uploads],
    add: (photo: UploadedPostPhoto) => setUploads((list) => [...list, photo]),
  };
}
