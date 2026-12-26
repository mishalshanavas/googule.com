import { App } from 'aws-cdk-lib';
import { googuleStack } from './stack';

const app = new App();
const phase = app.node.tryGetContext('phase') ?? 'bucket';
if (phase !== 'bucket' && phase !== 'live') throw new Error('Use -c phase=bucket or -c phase=live.');
googuleStack(app, phase === 'live');
