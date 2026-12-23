import mermaid, { type IconifyIcon } from 'mermaid'
import pack from './icons.json'

export interface StudioIcon {
  value: string
  label: string
  keywords: string
  image: IconifyIcon
}

const images: Readonly<Record<string, IconifyIcon>> = pack.icons
const builtins = [
  ['cloud', 'cloud'],
  ['database', 'database'],
  ['disk', 'hard-drive'],
  ['internet', 'public'],
  ['server', 'dns']
] as const

const acronyms: Record<string, string> = {
  aws: 'AWS',
  api: 'API',
  ec2: 'EC2',
  ecs: 'ECS',
  eks: 'EKS',
  iam: 'IAM',
  kms: 'KMS',
  rds: 'RDS',
  s3: 'S3',
  ses: 'SES',
  sns: 'SNS',
  sqs: 'SQS',
  elb: 'ELB',
  dns: 'DNS',
  sql: 'SQL',
  cdn: 'CDN',
  vpn: 'VPN',
  nodejs: 'Node.js',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  mongodb: 'MongoDB',
  javascript: 'JavaScript',
  typescript: 'TypeScript'
}

function label(name: string): string {
  return name
    .split('-')
    .map((word) => acronyms[word] ?? word[0].toUpperCase() + word.slice(1))
    .join(' ')
}

const extraKeywords: Record<string, string> = {
  'aws-cloudfront': 'cdn content delivery',
  'aws-elb': 'load balancer',
  'aws-api-gateway': 'api gateway',
  'aws-sqs': 'queue messaging',
  'aws-sns': 'notification messaging pubsub',
  'google-cloud': 'gcp',
  'azure-icon': 'microsoft cloud',
  kubernetes: 'k8s container orchestration',
  'deployed-code': 'microservice container',
  'hard-drive': 'disk storage',
  public: 'internet web globe',
  security: 'auth authentication authorization'
}

export const studioIcons: readonly StudioIcon[] = [
  ...builtins.map(([value, image]) => ({
    value,
    label: label(value),
    keywords: `built-in ${value}`,
    image: images[image]
  })),
  ...Object.entries(images).map(([name, image]) => ({
    value: `studio:${name}`,
    label: label(name),
    keywords: `${name.replaceAll('-', ' ')} ${extraKeywords[name] ?? ''}`,
    image
  }))
]

/** Register synchronously on the same Mermaid instance used by the renderer. */
export function registerStudioIcons(): void {
  mermaid.registerIconPacks([{ name: 'studio', icons: pack }])
}
