import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import type { CreateCustomerAddressFormValues } from '@dakly/contracts/customer-addresses';
import type { AreaSearchResult } from '@dakly/contracts/delivery';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';

import { AreaCombobox } from '@/components/area-combobox';

export function AddressAreaField() {
  const form = useFormContext<CreateCustomerAddressFormValues>();
  const [selected, setSelected] = useState<AreaSearchResult | null>(null);
  const areaId = useWatch({ control: form.control, name: 'bdAreaId' });
  const area = selected?.id === areaId ? selected : null;
  return (
    <FormField
      name="bdAreaId"
      label="Thana or area"
      optional
      action={
        area ? (
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={() => form.setValue('bdAreaId', null)}
          >
            Clear area
          </Button>
        ) : null
      }
    >
      {(control) => (
        <AreaCombobox
          control={control}
          area={area}
          showDistrict
          onChange={(next) => {
            setSelected(next);
            form.setValue('bdAreaId', next.id);
            form.setValue('district', next.districtName);
          }}
        />
      )}
    </FormField>
  );
}
