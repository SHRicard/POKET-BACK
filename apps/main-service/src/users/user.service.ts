import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AccessGateway, UserGateway } from '../../../repositories';
import { User, UserDocument } from '../../../repositories/users/user.schema';
import { PublicUser } from './dto/user.dto';

@Injectable()
export class UserService {
  constructor(
    private readonly userGateway: UserGateway,
    private readonly accessGateway: AccessGateway,
  ) {}

  /** Creates a user; the password, when given, is stored as a bcrypt hash. */
  async create(
    data: Partial<User> & { email: string; fullName: string },
  ): Promise<UserDocument> {
    if (await this.userGateway.existsByEmail(data.email)) {
      throw new ConflictException(
        `User with email ${data.email} already exists`,
      );
    }
    const password = data.password
      ? await bcrypt.hash(data.password, 10)
      : undefined;
    return this.userGateway.create({ ...data, password, isActive: true });
  }

  async findOne(id: string): Promise<UserDocument> {
    const user = await this.userGateway.findById(id);
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    return user;
  }

  findByEmail(email: string): Promise<UserDocument | null> {
    return this.userGateway.findByEmail(email);
  }

  saveTokens(
    userId: string,
    tokens: { accessToken: string; refreshToken: string },
  ) {
    return this.accessGateway.upsertTokens(userId, tokens);
  }

  findAccessByUserId(userId: string) {
    return this.accessGateway.findByUserId(userId);
  }

  toPublic(user: UserDocument): PublicUser {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      profileImage: user.profileImage,
      language: user.language,
    };
  }
}
