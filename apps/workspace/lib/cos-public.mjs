// Safe to import in the Edge middleware: no credentials or Node dependencies.
export function cosOrigin(env = process.env) {
  if (!/^[a-z0-9][a-z0-9-]{1,49}-[0-9]{5,20}$/.test(env.COS_BUCKET || "") ||
      !/^[a-z][a-z0-9-]{2,39}$/.test(env.COS_REGION || "")) return "";
  return `https://${env.COS_BUCKET}.cos.${env.COS_REGION}.myqcloud.com`;
}
