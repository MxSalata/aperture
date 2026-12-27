/**
 * Which writes of the portal's forms a server with these body rules would refuse.
 *
 * `operations` are the rules as write-contract.mjs records them; `forms` is e2e/form-bodies.json:
 * for each operation, the bodies the forms send, by their shape (null a plain value, one item for a
 * list) and whether the object was new. A write sent without a body has `body` absent.
 */
export function formRefusals(operations, forms) {
  const out = [];
  for (const [op, bodies] of Object.entries(forms))
    for (const { body, created } of bodies) {
      const rule = operations[op];
      if (!rule || rule.served === false) out.push(`${op}: not served`);
      else if (rule.body && body === undefined) out.push(`${op}: needs a JSON body, and the form sends none`);
      else if (rule.body)
        for (const problem of problems(body, rule, !!created)) out.push(`${op}: ${problem}`);
    }
  return [...new Set(out)];
}

function problems(value, { fields = {}, open }, created, parent = '') {
  const out = [];
  for (const [key, v] of Object.entries(value)) {
    const name = parent ? `${parent}.${key}` : key;
    const field = fields[key];
    const structured = v !== null;
    if (!field) {
      if (!open) out.push(`${name} is not expected`);
    } else if (!field.type) {
      if (structured) out.push(`${name} has to be a plain value`);
    } else if (!structured) out.push(`${name} has to be ${field.type === 'list' ? 'a list' : 'an object'}`);
    else if (field.type === 'object') out.push(...problems(v, field, created, name));
    else if (Array.isArray(v) && v.length) {
      if (!field.fields && !field.open && v[0] !== null) out.push(`${name}[0] has to be a plain value`);
      if ((field.fields || field.open) && v[0] === null) out.push(`${name}[0] has to be an object`);
      if (field.fields && v[0] !== null) out.push(...problems(v[0], field, created, `${name}[0]`));
    }
  }
  for (const [key, field] of Object.entries(fields))
    if (!(key in value) && (field.required === 'always' || (field.required === 'create' && created)))
      out.push(`${parent ? `${parent}.${key}` : key} is required`);
  return out;
}
