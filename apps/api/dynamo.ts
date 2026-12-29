import { profileKeys } from './profile-match';
import { DynamoDBClient, ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, ScanCommand, PutCommand, TransactWriteCommand, UpdateCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DEBATE_DURATION, type Argument } from '../../packages/shared/debate';
import { tokenHash } from './auth';
import type { AdminProfile, ReviewAction } from '../../packages/shared/admin';
import { profileSummary, phraseKeys, type DebateDraft, type DebateEntry, type DebateRecord, type NameRecord, type SavedProfile, type Store } from './store';

export class DynamoStore implements Store {
  private readonly db = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 2 }), {
    marshallOptions: { removeUndefinedValues: true },
  });

  constructor(private readonly table: string) {}

  private async read(pk: string) {
    const result = await this.db.send(new GetCommand({ TableName: this.table, Key: { pk }, ConsistentRead: true }));
    return result.Item;
  }

  async debate(id: string) {
    return await this.read('#debate:' + id) as DebateRecord | undefined;
  }

  async reserveDebate(id: string, draft: DebateDraft, now: number) {
    try {
      await this.db.send(new PutCommand({
        TableName: this.table, Item: { pk: '#debate:' + id, ...draft },
        ConditionExpression: 'attribute_not_exists(pk) OR (attribute_not_exists(argument) AND leaseUntil <= :now AND tokenHash = :hash AND topic = :topic AND side = :position)',
        ExpressionAttributeValues: { ':now': now, ':hash': draft.tokenHash, ':topic': draft.topic, ':position': draft.side },
      }));
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  private async updateDebate(id: string, condition: string, update: string, values: Record<string, unknown>) {
    try {
      await this.db.send(new UpdateCommand({
        TableName: this.table, Key: { pk: '#debate:' + id },
        ConditionExpression: condition, UpdateExpression: update, ExpressionAttributeValues: values,
      }));
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async releaseDebate(id: string, lease: string) {
    await this.updateDebate(id, 'lease = :lease AND attribute_not_exists(argument)', 'SET leaseUntil = :zero', {
      ':lease': lease, ':zero': 0,
    });
  }

  async debateEntries(now: number) {
    const index = await this.read('#debate-index');
    return ((index?.entries ?? []) as DebateEntry[]).filter(entry => entry.expiresAt > now);
  }

  // Compare the index revision in the same transaction as the publication or removal.
  // Retry concurrent edits against the latest list so unrelated topics survive.
  private async changeIndex(id: string, now: number, condition: string, update: string,
    values: Record<string, unknown>, entry?: DebateEntry) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const index = await this.read('#debate-index');
      const entries = ((index?.entries ?? []) as DebateEntry[]).filter(item =>
        item.expiresAt > now && item.id !== id && item.key !== entry?.key);
      if (entry) entries.push(entry);
      const revision = index?.revision ?? 0;
      try {
        await this.db.send(new TransactWriteCommand({ TransactItems: [
          { Update: {
            TableName: this.table, Key: { pk: '#debate:' + id },
            ConditionExpression: condition, UpdateExpression: update, ExpressionAttributeValues: values,
          } },
          { Put: {
            TableName: this.table,
            Item: { pk: '#debate-index', entries, revision: revision + 1 },
            ConditionExpression: index ? 'revision = :previous' : 'attribute_not_exists(pk)',
            ExpressionAttributeValues: index ? { ':previous': revision } : undefined,
          } },
        ] }));
        return true;
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
        if (error.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') return false;
        if (!error.CancellationReasons?.some(reason =>
          reason.Code === 'ConditionalCheckFailed' || reason.Code === 'TransactionConflict')) throw error;
        await new Promise(resolve => setTimeout(resolve, 15 * (attempt + 1)));
      }
    }
    throw new Error('Debate index busy');
  }

  async publishDebate(id: string, lease: string, argument: Argument, expiresAt: number, entry?: DebateEntry) {
    const condition = 'lease = :lease AND attribute_not_exists(argument)';
    const update = 'SET argument = :argument, expiresAt = :deadline, expires = :ttl';
    const values = { ':lease': lease, ':argument': argument, ':deadline': expiresAt, ':ttl': Math.ceil(expiresAt / 1000) };
    if (!entry) return this.updateDebate(id, condition, update, values);
    return this.changeIndex(id, expiresAt - DEBATE_DURATION, condition, update, values, entry);
  }

  async endDebate(id: string, tokenHash: string) {
    await this.changeIndex(id, Date.now(), 'tokenHash = :hash AND attribute_exists(argument)', 'SET ended = :ended', {
      ':hash': tokenHash, ':ended': true,
    });
  }

  async adminProfiles(cursor?: string) {
    // A scan page can contain only index/rate records. Always pass the continuation key.
    const page = await this.db.send(new ScanCommand({
      TableName: this.table, Limit: 100, ConsistentRead: true,
      ExclusiveStartKey: cursor ? { pk: cursor } : undefined,
      FilterExpression: 'attribute_exists(#e.#id)',
      ProjectionExpression: 'pk, #e.#id, #e.sharedUntil, #e.searchName, #e.#aliases, #e.revision, #hidden, reports, reportEpoch',
      ExpressionAttributeNames: { '#e': 'entry', '#id': 'id', '#aliases': 'aliases', '#hidden': 'hidden' },
    }));
    return { profiles: (page.Items ?? []).map(row => profileSummary(row.pk, row)),
      cursor: page.LastEvaluatedKey?.pk as string | undefined };
  }

  async reviewProfile(name: string, expected: AdminProfile, action: ReviewAction) {
    const reset = action !== 'hide';
    try {
      await this.db.send(new UpdateCommand({
        TableName: this.table, Key: { pk: name },
        ConditionExpression: '#e.#id = :id AND #e.revision = :rev AND ' +
          (expected.hidden ? '#hidden = :old' : '(attribute_not_exists(#hidden) OR #hidden = :old)') + ' AND ' +
          (expected.reports ? 'reports = :count' : '(attribute_not_exists(reports) OR reports = :count)') + ' AND ' +
          (expected.epoch ? 'reportEpoch = :epoch' : '(attribute_not_exists(reportEpoch) OR reportEpoch = :epoch)'),
        UpdateExpression: 'SET #hidden = :hide' + (reset ? ', reports = :zero, reportEpoch = :next' : ''),
        ExpressionAttributeNames: { '#e': 'entry', '#id': 'id', '#hidden': 'hidden' },
        ExpressionAttributeValues: { ':id': expected.id, ':rev': expected.revision, ':old': expected.hidden,
          ':count': expected.reports, ':epoch': expected.epoch, ':hide': !reset,
          ...(reset && { ':zero': 0, ':next': expected.epoch + 1 }) },
      }));
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async lookup(name: string) {
    return await this.read(name) as NameRecord | undefined;
  }

  async nameForId(id: string) {
    return (await this.read('#id:' + id))?.name as string | undefined;
  }

  async profileCandidates(keys: string[]) {
    const rows = await Promise.all(keys.map(key => this.read(key)));
    return new Set(rows.flatMap(row => [...(row?.members as Set<string> ?? [])]));
  }

  private phraseWrites(name: string, next: SavedProfile, previous?: SavedProfile) {
    const before = previous ? phraseKeys(name, previous) : new Set<string>();
    const after = phraseKeys(name, next);
    const writes: NonNullable<TransactWriteCommandInput['TransactItems']> = [];
    // The name is immutable. ADD is idempotent and indexes legacy profiles on edit.
    for (const key of profileKeys(name)) {
      writes.push({ Update: {
        TableName: this.table, Key: { pk: key },
        UpdateExpression: 'ADD #members :names',
        ExpressionAttributeNames: { '#members': 'members' },
        ExpressionAttributeValues: { ':names': new Set([name]) },
      } });
    }
    for (const key of after) {
      if (before.has(key)) continue;
      writes.push({ Update: {
        TableName: this.table, Key: { pk: key },
        ConditionExpression: 'attribute_not_exists(phraseOwner) AND attribute_not_exists(entry) AND (attribute_not_exists(#hidden) OR #hidden = :false)',
        UpdateExpression: 'SET phraseOwner = :name',
        ExpressionAttributeNames: { '#hidden': 'hidden' },
        ExpressionAttributeValues: { ':false': false, ':name': name },
      } });
    }
    for (const key of before) {
      if (after.has(key)) continue;
      writes.push({ Update: {
        TableName: this.table, Key: { pk: key },
        ConditionExpression: 'phraseOwner = :name',
        UpdateExpression: 'REMOVE phraseOwner',
        ExpressionAttributeValues: { ':name': name },
      } });
    }
    return writes;
  }

  async create(name: string, entry: SavedProfile) {
    try {
      await this.db.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName: this.table, Key: { pk: name },
          ConditionExpression: 'attribute_not_exists(entry) AND attribute_not_exists(phraseOwner) AND (attribute_not_exists(#hidden) OR #hidden = :false)',
          UpdateExpression: 'SET entry = :entry',
          ExpressionAttributeNames: { '#hidden': 'hidden' },
          ExpressionAttributeValues: { ':entry': entry, ':false': false },
        } },
        { Put: { TableName: this.table, Item: { pk: '#id:' + entry.id, name }, ConditionExpression: 'attribute_not_exists(pk)' } },
        ...this.phraseWrites(name, entry),
      ] }));
      return true;
    } catch (error) {
      if (error instanceof TransactionCanceledException &&
          error.CancellationReasons?.some((reason) => reason.Code === 'ConditionalCheckFailed')) return false;
      throw error;
    }
  }

  async deleteProfile(name: string, entry: SavedProfile) {
    const writes: NonNullable<TransactWriteCommandInput['TransactItems']> = [
      { Update: {
        TableName: this.table, Key: { pk: name },
        ConditionExpression: 'entry.#id = :id AND entry.revision = :revision',
        UpdateExpression: 'REMOVE entry, #hidden, reports ADD reportEpoch :one',
        ExpressionAttributeNames: { '#id': 'id', '#hidden': 'hidden' },
        ExpressionAttributeValues: { ':id': entry.id, ':revision': entry.revision, ':one': 1 },
      } },
      { Delete: { TableName: this.table, Key: { pk: '#id:' + entry.id } } },
    ];
    for (const key of phraseKeys(name, entry)) {
      writes.push({ Update: {
        TableName: this.table, Key: { pk: key },
        ConditionExpression: 'phraseOwner = :name',
        UpdateExpression: 'REMOVE phraseOwner',
        ExpressionAttributeValues: { ':name': name },
      } });
    }
    for (const key of profileKeys(name)) {
      writes.push({ Update: {
        TableName: this.table, Key: { pk: key },
        UpdateExpression: 'DELETE #members :names',
        ExpressionAttributeNames: { '#members': 'members' },
        ExpressionAttributeValues: { ':names': new Set([name]) },
      } });
    }
    try {
      await this.db.send(new TransactWriteCommand({ TransactItems: writes }));
      return true;
    } catch (error) {
      if (error instanceof TransactionCanceledException &&
          error.CancellationReasons?.some(reason => reason.Code === 'ConditionalCheckFailed')) return false;
      throw error;
    }
  }

  async update(name: string, previous: SavedProfile, next: SavedProfile) {
    try {
      const update = {
        TableName: this.table, Key: { pk: name },
        ConditionExpression: 'entry.#id = :id AND entry.revision = :revision AND (attribute_not_exists(#hidden) OR #hidden = :false)',
        UpdateExpression: 'SET entry = :entry',
        ExpressionAttributeNames: { '#id': 'id', '#hidden': 'hidden' },
        ExpressionAttributeValues: { ':id': previous.id, ':revision': previous.revision, ':entry': next, ':false': false },
      };
      const writes = this.phraseWrites(name, next, previous);
      if (writes.length) {
        await this.db.send(new TransactWriteCommand({ TransactItems: [{ Update: update }, ...writes] }));
      } else {
        await this.db.send(new UpdateCommand(update));
      }
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      if (error instanceof TransactionCanceledException &&
          error.CancellationReasons?.some(reason => reason.Code === 'ConditionalCheckFailed')) return false;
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
