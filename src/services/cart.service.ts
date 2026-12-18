import { toCartResponse } from '../mappers/cart.mapper';
import { cartRepository } from '../repositories/cart.repository';

export const cartService = {
  async getCart(userId: string) {
    const cart = await cartRepository.findByUserId(userId);
    return toCartResponse(cart);
  },
};
