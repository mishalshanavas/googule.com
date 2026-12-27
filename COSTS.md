# Hosting costs

Amplify Gen 3 hosts the application in US East (N. Virginia). Check the active plan and usage in the Amplify console. The `GooguleProfiles` table uses on-demand billing. The private S3 bucket stores staged uploads and reviewed photos. Staging objects expire after one day.

Profile drafts use OpenAI tokens and can incur web search charges for links. Pasting an external agent’s JSON into the importer makes no AI call.

Debate creation, on-demand second pages and semantic matching across all browsers use the OpenAI Responses API and incur token charges. Opening an existing share link and repeating the original topic reuse the stored argument without a model call.

- [OpenAI API pricing](https://developers.openai.com/api/docs/pricing)
- [Amplify pricing](https://aws.amazon.com/amplify/pricing/)
- [DynamoDB on-demand pricing](https://aws.amazon.com/dynamodb/pricing/on-demand/)
- [Amazon S3 pricing](https://aws.amazon.com/s3/pricing/)
