import type { FieldValues, Resolver } from 'react-hook-form';
import type { ZodType } from 'zod';

// zod is about 95 KB gzip, so a form that only needs it once someone submits loads it then, and
// the first screen does not wait for it.
export function lazyZodResolver<Input extends FieldValues, Output>(
  loadSchema: () => Promise<ZodType<Output, Input>>,
): Resolver<Input, undefined, Output> {
  return async (values, context, options) => {
    const [{ zodResolver }, schema] = await Promise.all([
      import('@hookform/resolvers/zod'),
      loadSchema(),
    ]);
    return zodResolver(schema)(values, context, options);
  };
}
