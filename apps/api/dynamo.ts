import { DynamoDBClient, ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { tokenHash } from './auth';
import type { NameRecord, SavedProfile, Store } from './store';

export class DynamoStore implements Store {
  private readonly db = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 2 }), {
    marshallOptions: { removeUndefinedValues: true },
  });

  constructor(private readonly table: string) {}

  private async read(pk: string) {
    const result = await this.db.send(new GetCommand({ TableName: this.table, Key: { pk }, ConsistentRead: true }));
    return result.Item;
  }

  async lookup(name: string) {
    return await this.read(name) as NameRecord | undefined;
  }

  async nameForId(id: string) {
    return (await this.read('#id:' + id))?.name as string | undefined;
  }

  async create(name: string, entry: SavedProfile) {
    try {
      await this.db.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName: this.table, Key: { pk: name },
          ConditionExpression: 'attribute_not_exists(entry) AND (attribute_not_exists(#hidden) OR #hidden = :false)',
          UpdateExpression: 'SET entry = :entry',
          ExpressionAttributeNames: { '#hidden': 'hidden' },
          ExpressionAttributeValues: { ':entry': entry, ':false': false },
        } },
        { Put: { TableName: this.table, Item: { pk: '#id:' + entry.id, name }, ConditionExpression: 'attribute_not_exists(pk)' } },
      ] }));
      return true;
    } catch (error) {
      if (error instanceof TransactionCanceledException &&
          error.CancellationReasons?.some((reason) => reason.Code === 'ConditionalCheckFailed')) return false;
      throw error;
    }
  }

  async update(name: string, previous: SavedProfile, next: SavedProfile) {
    try {
      await this.db.send(new UpdateCommand({
        TableName: this.table, Key: { pk: name },
        ConditionExpression: 'entry.revision = :revision AND (attribute_not_exists(#hidden) OR #hidden = :false)',
        UpdateExpression: 'SET entry = :entry',
        ExpressionAttributeNames: { '#hidden': 'hidden' },
        ExpressionAttributeValues: { ':revision': previous.revision, ':entry': next, ':false': false },
      }));
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async rate(key: string, expires: number, limit: number) {
    try {
      await this.db.send(new UpdateCommand({
        TableName: this.table, Key: { pk: '#rate:' + key },
        ConditionExpression: 'attribute_not_exists(#count) OR #count < :limit',
        UpdateExpression: 'SET expires = :expires ADD #count :one',
        ExpressionAttributeNames: { '#count': 'count' },
        ExpressionAttributeValues: { ':limit': limit, ':expires': expires, ':one': 1 },
      }));
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async report(name: string, reporter: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await this.lookup(name);
      if (row?.hidden) return 'hidden';
      const epoch = row?.reportEpoch ?? 0;
      const count = row?.reports ?? 0;
      const pk = '#report:' + tokenHash(name) + ':' + epoch + ':' + reporter;
      try {
        await this.db.send(new TransactWriteCommand({ TransactItems: [
          { Put: { TableName: this.table, Item: { pk }, ConditionExpression: 'attribute_not_exists(pk)' } },
          { Update: {
            TableName: this.table, Key: { pk: name },
            ConditionExpression: '(attribute_not_exists(#hidden) OR #hidden = :false) AND ' +
              (row?.reports === undefined ? 'attribute_not_exists(reports)' : 'reports = :count') + ' AND ' +
              (row?.reportEpoch === undefined ? 'attribute_not_exists(reportEpoch)' : 'reportEpoch = :epoch'),
            UpdateExpression: 'SET reports = :next, #hidden = :hidden',
            ExpressionAttributeNames: { '#hidden': 'hidden' },
            ExpressionAttributeValues: {
              ':false': false, ':next': count + 1, ':hidden': count + 1 >= 3,
              ...(row?.reports !== undefined ? { ':count': count } : {}),
              ...(row?.reportEpoch !== undefined ? { ':epoch': epoch } : {}),
            },
          } },
        ] }));
        return 'recorded';
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
        const reasons = error.CancellationReasons ?? [];
        if (reasons[0]?.Code === 'ConditionalCheckFailed') return 'duplicate';
        if (reasons[1]?.Code !== 'ConditionalCheckFailed' && !reasons.some((reason) => reason.Code === 'TransactionConflict')) throw error;
      }
    }
    return 'retry';
  }
}
