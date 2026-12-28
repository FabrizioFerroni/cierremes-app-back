import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Authorize } from '@/auth/decorators/authorized.decorator';
import { ErrorResponseDto } from '@/shared/utils/dtos/swagger/errorresponse.dto';
import { OkResponseDto } from '@/shared/utils/dtos/swagger/okresponse.dto';
import { MultimonedaService } from '../service/multimoneda.service';
import { MonedaBasePropuestaDto } from '../dto/moneda-base-propuesta.dto';

@Controller('multimoneda')
@ApiTags('Multimoneda')
@ApiBearerAuth()
@Authorize()
export class MonedaBaseController {
  constructor(private readonly multimoneda: MultimonedaService) {}

  @Get('moneda-base-propuesta')
  @ApiOperation({
    summary: 'Propone la moneda base según el país (no la cambia)',
  })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiQuery({ name: 'pais', type: 'string', required: false })
  propuesta(@Query() param: MonedaBasePropuestaDto) {
    return this.multimoneda.monedaBasePropuesta(param);
  }
}
