const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
export function normalizeFieldType(propertySchema, prefix = 'x-lightheart') {
    if (propertySchema[`${prefix}-localized`] === true) {
        return null;
    }
    if (propertySchema[`${prefix}-field-kind`] === 'asset') {
        return 'asset';
    }
    if (propertySchema[`${prefix}-field-kind`] === 'asset-list') {
        return 'asset-list';
    }
    if (propertySchema[`${prefix}-field-kind`] !== undefined) {
        return null;
    }
    if (Array.isArray(propertySchema.enum) && propertySchema.enum.every((value) => typeof value === 'string')) {
        return 'select';
    }
    const ui = propertySchema[`${prefix}-ui`];
    if (isObject(ui) && ui.widget === 'textarea') {
        return 'textarea';
    }
    switch (propertySchema.type) {
        case 'string':
            return 'text';
        case 'integer':
        case 'number':
            return 'number';
        case 'boolean':
            return 'checkbox';
        default:
            return null;
    }
}
function fail(code, name) {
    throw Object.assign(new Error(`${code} (${name})`), { code, field: name });
}
/** Normalize a selection of top-level fields. The host resolves the authorized schema. */
export function resolveFields(schema, fields, prefix = 'x-lightheart') {
    const required = new Set(schema.required);
    const seen = new Set();
    return fields.map(field => {
        if (!field.name.trim() || seen.has(field.name))
            fail('FORM_FIELD_INVALID', field.name);
        seen.add(field.name);
        const property = Object.hasOwn(schema.properties, field.name) && schema.properties[field.name];
        if (!isObject(property))
            fail('FORM_FIELD_NOT_IN_SCHEMA', field.name);
        const derived = normalizeFieldType(property, prefix);
        if (!derived)
            fail('FORM_FIELD_UNSUPPORTED', field.name);
        const type = field.type ?? derived;
        const text = (kind) => kind === 'text' || kind === 'textarea';
        if (type !== derived && !(text(type) && text(derived)))
            fail('FORM_FIELD_TYPE_MISMATCH', field.name);
        const base = { name: field.name, label: field.label ?? field.name, type,
            required: field.required ?? required.has(field.name) };
        if (type !== 'select')
            return { ...base, options: [] };
        const values = property.enum;
        const options = field.options ?? values.map(value => ({ value, label: value }));
        if (!options.length)
            fail('FORM_FIELD_SELECT_OPTIONS_REQUIRED', field.name);
        if (options.some(option => !values.includes(option.value)))
            fail('FORM_FIELD_SELECT_OPTIONS_INVALID', field.name);
        return { ...base, options: options.map(({ value, label }) => ({ value, label })) };
    });
}
