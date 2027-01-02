import { ValidationPipe } from '@nestjs/common';

/**
 * Checks a request body against the class that its route declares. Use it on
 * every controller whose routes aren't generated from a record type.
 *
 * A field the class doesn't know is neither refused nor passed off as checked.
 * Sign-in forms send their other fields too, and a site can describe its
 * profile with columns that have no validators. So routes name the fields they
 * use, and never save a whole body.
 */
export const accountRequestPipe = new ValidationPipe();
